
import { GoogleGenAI, Type, Schema, GenerateContentResponse } from "@google/genai";
import { Document, ChatResponse, Message } from '../types';
import { SYSTEM_INSTRUCTION } from '../constants';

// Initialize Gemini Client
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// Strict JSON schema for Text-Only Mode
const responseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description: "The formatted answer (Markdown supported). Use tables for pricing.",
    },
    sources: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          file: { type: Type.STRING },
          location: { type: Type.STRING },
        },
      },
      description: "List of sources used.",
    },
    files: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          type: { type: Type.STRING, enum: ["pdf", "excel", "image", "video", "other"] },
          description: { type: Type.STRING },
          docId: { type: Type.STRING }
        },
        required: ["name", "type", "docId"]
      },
      description: "Files to attach."
    }
  },
  required: ["answer", "sources"],
};

/**
 * Helper to retry API calls on 429 (Rate Limit) errors.
 */
const callWithRetry = async <T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> => {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error: any) {
      attempt++;
      const msg = error?.message || error?.toString() || '';
      const status = error?.status || error?.code || error?.error?.code;
      const isRateLimit = status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
      const isServerOverload = status === 503 || msg.includes('503');

      if ((isRateLimit || isServerOverload) && attempt <= maxRetries) {
        const delayMs = attempt === 1 ? 2000 : attempt === 2 ? 5000 : 10000;
        console.warn(`Gemini API Rate Limit (${status}). Retrying in ${delayMs}ms...`);
        await new Promise(resolve => setTimeout(resolve, delayMs));
        continue;
      }
      throw error;
    }
  }
};

export const queryKnowledgeBase = async (
  query: string,
  history: Message[],
  documents: Document[],
  attachment?: string // Base64 Data URI
): Promise<ChatResponse> => {
  try {
    // 1. Context Construction
    const contextString = documents.length > 0 
      ? documents.map(doc => `
        --- DOCUMENT START ---
        ID: ${doc.id}
        Title: ${doc.title}
        Type: ${doc.type}
        Company: ${doc.company}
        Content:
        ${doc.content}
        --- DOCUMENT END ---
        `).join('\n')
      : "NO INTERNAL DOCUMENTS AVAILABLE. ANSWER USING ONLY GENERAL KNOWLEDGE.";

    // 2. History
    const recentHistory = history.slice(-10);
    const historyString = recentHistory.map(msg => 
      `${msg.role === 'user' ? 'USER' : 'ASSISTANT'}: ${msg.content}`
    ).join('\n');

    // 3. Prompt Construction
    const fullPromptText = `
    CONTEXT_DATA (Knowledge Base):
    ${contextString}

    CONVERSATION_HISTORY:
    ${historyString}

    CURRENT_USER_QUERY:
    ${query}
    `;

    // 4. Mode Selection: Visual vs Text
    // Detect if user wants image generation (e.g. "Create an image", "Render this") OR has attached an image
    const isImageGenerationRequest = /render|visualize|place|design|sketch|draw/i.test(query) || /(create|generate|make).*(image|photo|picture)/i.test(query);
    const shouldUseVisualModel = attachment || isImageGenerationRequest;

    if (shouldUseVisualModel) {
      // --- VISUAL / RENDERING MODE ---
      // We use 'gemini-2.5-flash-image' for image analysis AND generation capabilities.
      // We do NOT use JSON schema because the model might return an image part which breaks JSON parsing.
      
      const parts: any[] = [];

      // Add image if attached (Analysis / Editing Mode)
      if (attachment) {
          const base64Data = attachment.split(',')[1];
          const mimeType = attachment.split(';')[0].split(':')[1] || 'image/jpeg';
          parts.push({
            inlineData: {
                mimeType: mimeType,
                data: base64Data
            }
          });
      }

      // Add text prompt
      parts.push({ text: fullPromptText });

      const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: { parts: parts },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          // Explicitly disabling JSON mode to allow Image Parts in response
          temperature: 0.4,
        },
      }));

      // Parse Mixed Response (Text + potential Image)
      let finalText = "";
      if (response.candidates?.[0]?.content?.parts) {
        for (const part of response.candidates[0].content.parts) {
          if (part.text) {
            finalText += part.text;
          } else if (part.inlineData) {
            // Generated Rendered Image
            const imgUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
            finalText += `\n\n![AI Rendered Design](${imgUrl})\n\n`;
          }
        }
      }

      return {
        answer: finalText || "I processed your request but the model returned no content.",
        sources: [], // Citations handled generally in visual mode
        files: []
      };

    } else {
      // --- TEXT ONLY MODE ---
      // Use standard model with strictly structured JSON output
      const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: fullPromptText,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: responseSchema,
          temperature: 0.3,
        },
      }));

      const text = response.text;
      if (!text) throw new Error("Empty response");
      return JSON.parse(text) as ChatResponse;
    }

  } catch (error) {
    console.error("Gemini Error:", error);
    return {
      answer: "I encountered an error. If you uploaded a large image, try resizing it. " + ((error as any).message || ""),
      sources: []
    };
  }
};

/**
 * Analyzes media for indexing (Admin Tool)
 */
export const analyzeMediaContent = async (
  fileData: { data: string; mimeType: string } | string,
  type: 'Video' | 'Image' | 'Link'
): Promise<string> => {
  try {
    let prompt = "";
    let contents: any = [];

    if (type === 'Video') {
      prompt = "Analyze video. Summary + Transcript.";
    } else if (type === 'Image') {
      prompt = "OCR and Describe all elements.";
    } else if (type === 'Link') {
      prompt = `Summarize URL: ${fileData}`;
      const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      }));
      return response.text || "No summary.";
    }

    if (typeof fileData === 'object' && fileData.data) {
      const base64Data = fileData.data.split(',')[1];
      contents = [
        { inlineData: { mimeType: fileData.mimeType, data: base64Data } },
        { text: prompt }
      ];
      const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
        model: 'gemini-2.5-flash-image', // Using image model for indexing analysis too
        contents: { parts: contents }, 
      }));
      return response.text || "No analysis.";
    }
    return "Invalid data.";
  } catch (error) {
    console.error("Media Analysis Error:", error);
    return "Error analyzing media.";
  }
};

export const analyzeWebContent = async (url: string, mode: 'Web' | 'Drive' = 'Web'): Promise<string> => {
  // Existing logic kept for compatibility
  try {
    const prompt = mode === 'Drive' 
        ? `Read and summarize Google Drive Doc: ${url}` 
        : `Research website: ${url}. Extract business info, products, contact details.`;

    const response = await callWithRetry<GenerateContentResponse>(() => ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: { tools: [{ googleSearch: {} }] }
    }));

    if (response.text) return response.text;
    
    // Fallback to chunks
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (chunks) {
        return chunks.map((c: any) => c.web?.snippet).join('\n\n') || "No content found.";
    }

    return "Could not extract content.";
  } catch (error) {
    console.error(error);
    return "Error analyzing URL.";
  }
};
