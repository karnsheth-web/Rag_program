
import React, { useState, useRef, useEffect } from 'react';
import { Message, Document, QuickReply } from '../types';
import { queryKnowledgeBase } from '../services/geminiService';
import { Send, Bot, User, FileText, Loader2, Image as ImageIcon, Download, FileSpreadsheet, Globe, Video as VideoIcon, HardDrive, Paperclip, AlertTriangle, X, ExternalLink, RefreshCw } from 'lucide-react';
// @ts-ignore
import { jsPDF } from 'jspdf';

interface ChatInterfaceProps {
  documents: Document[];
  quickReplies: QuickReply[];
}

const ChatInterface: React.FC<ChatInterfaceProps> = ({ documents, quickReplies }) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: 'Hello! I am the Credo Design & Sales Assistant.\n\nYou can upload a photo of your space, and I can suggest planters, provide quotes, or even render a design for you.',
      timestamp: Date.now()
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  
  // User Upload State
  const [attachment, setAttachment] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
        // Simple size check (5MB)
        if (file.size > 5 * 1024 * 1024) {
            alert("File is too large. Please upload an image under 5MB.");
            return;
        }

        const reader = new FileReader();
        reader.onload = (evt) => {
            const result = evt.target?.result as string;
            setAttachment(result);
        };
        reader.readAsDataURL(file);
    }
    // Reset input so same file can be selected again
    e.target.value = '';
  };

  const removeAttachment = () => {
    setAttachment(null);
  };

  const handleSend = async (text?: string) => {
    const content = text || inputValue;
    if ((!content.trim() && !attachment) || isLoading) return;

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: content,
      attachment: attachment || undefined,
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputValue('');
    setAttachment(null); // Clear after sending
    setIsLoading(true);

    try {
      // Pass attachment to service
      const response = await queryKnowledgeBase(
          userMsg.content, 
          messages, 
          documents,
          userMsg.attachment
      );
      
      const botMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: response.answer,
        sources: response.sources,
        files: response.files,
        timestamp: Date.now()
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (error) {
      console.error(error);
      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: "Sorry, I encountered a system error processing your request.",
        timestamp: Date.now()
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Helper to render bold text, bullets, AND IMAGES
  const renderFormattedText = (text: string, isUser: boolean) => {
    // 1. Check for Markdown Image syntax: ![alt](url)
    const imageRegex = /!\[(.*?)\]\((.*?)\)/g;
    const parts = [];
    let lastIndex = 0;
    let match;

    while ((match = imageRegex.exec(text)) !== null) {
        // Text before image
        if (match.index > lastIndex) {
            parts.push({ type: 'text', content: text.substring(lastIndex, match.index) });
        }
        // Image
        parts.push({ type: 'image', alt: match[1], url: match[2] });
        lastIndex = match.index + match[0].length;
    }
    // Remaining text
    if (lastIndex < text.length) {
        parts.push({ type: 'text', content: text.substring(lastIndex) });
    }
    
    // If no images, default to text processing
    if (parts.length === 0) parts.push({ type: 'text', content: text });

    return (
      <span className="leading-relaxed block">
        {parts.map((part, idx) => {
            if (part.type === 'image') {
                return (
                    <div key={idx} className="my-3 relative group inline-block max-w-full">
                         <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors rounded-lg cursor-zoom-in z-10" onClick={() => setPreviewImage(part.url!)}></div>
                         <img 
                            src={part.url} 
                            alt={part.alt} 
                            className="rounded-lg shadow-lg border border-gray-200 max-h-72 object-contain bg-gray-50"
                         />
                         <div className="text-[10px] text-gray-500 mt-1 italic flex items-center gap-1">
                             <ImageIcon className="w-3 h-3" /> {part.alt || 'Rendered Image'}
                         </div>
                    </div>
                );
            }

            // Bold/Italic formatting for text parts
            const subParts = part.content!.split(/(\*\*.*?\*\*)/g);
            return (
                <span key={idx}>
                    {subParts.map((subPart, i) => {
                        if (subPart.startsWith('**') && subPart.endsWith('**')) {
                            return (
                                <strong key={i} className={isUser ? "font-bold text-white" : "font-bold text-gray-900"}>
                                    {subPart.slice(2, -2)}
                                </strong>
                            );
                        }
                        return <span key={i}>{subPart}</span>;
                    })}
                </span>
            );
        })}
      </span>
    );
  };

  const getSourceIcon = (type: Document['type']) => {
    switch (type) {
        case 'PDF': return <FileText className="w-4 h-4 text-red-500" />;
        case 'Sheet': return <FileSpreadsheet className="w-4 h-4 text-green-600" />;
        case 'Web': return <Globe className="w-4 h-4 text-blue-500" />;
        case 'Image': return <ImageIcon className="w-4 h-4 text-purple-500" />;
        case 'Video': return <VideoIcon className="w-4 h-4 text-pink-500" />;
        case 'Drive': return <HardDrive className="w-4 h-4 text-yellow-500" />;
        default: return <FileText className="w-4 h-4 text-gray-500" />;
    }
  };

  // Helper for downloading files/images
  const downloadBlob = (url: string, filename: string) => {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-lg shadow-sm border border-gray-200 relative">
      {/* FULL SCREEN IMAGE LIGHTBOX */}
      {previewImage && (
        <div className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-sm flex items-center justify-center animate-in fade-in duration-200" onClick={() => setPreviewImage(null)}>
           <button 
             onClick={() => setPreviewImage(null)}
             className="absolute top-6 right-6 text-white/50 hover:text-white transition-colors p-2"
           >
             <X className="w-8 h-8" />
           </button>
           <img 
             src={previewImage} 
             alt="Preview" 
             className="max-h-[85vh] max-w-[90vw] object-contain rounded-sm shadow-2xl"
             onClick={(e) => e.stopPropagation()}
           />
           <div className="absolute bottom-8 left-1/2 -translate-x-1/2" onClick={(e) => e.stopPropagation()}>
              <button 
                onClick={() => downloadBlob(previewImage!, `image_${Date.now()}.jpg`)}
                className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white px-6 py-2.5 rounded-full border border-white/20 backdrop-blur-md transition-all text-sm font-medium"
              >
                <Download className="w-4 h-4" /> Download Image
              </button>
           </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {!isUser && (
                <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 shrink-0 mt-1">
                  <Bot className="w-4 h-4" />
                </div>
              )}
              
              <div className={`max-w-[85%] ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
                
                {/* User Attachment Bubble */}
                {msg.attachment && (
                     <div className={`mb-2 rounded-xl overflow-hidden border-2 ${isUser ? 'border-emerald-500' : 'border-gray-200'}`}>
                        <img 
                            src={msg.attachment} 
                            alt="Attached" 
                            className="max-h-48 w-auto object-cover cursor-zoom-in"
                            onClick={() => setPreviewImage(msg.attachment!)}
                        />
                     </div>
                )}

                <div
                  className={`p-4 rounded-2xl text-sm leading-relaxed shadow-sm ${
                    isUser
                      ? 'bg-emerald-600 text-white rounded-tr-none'
                      : 'bg-white border border-gray-100 text-gray-800 rounded-tl-none'
                  }`}
                >
                  <div className="space-y-1">
                    {msg.content.split('\n').map((line, i) => {
                      const trimmed = line.trim();
                      if (trimmed.startsWith('**Analysis**') || trimmed.startsWith('**Selection**')) {
                          return <div key={i} className="mt-4 mb-2">{renderFormattedText(line, isUser)}</div>
                      }
                      if (trimmed.startsWith('* ') || trimmed.startsWith('- ')) {
                        return (
                          <div key={i} className="flex gap-2 ml-1">
                            <span className={`mt-1.5 text-[10px] ${isUser ? 'text-emerald-200' : 'text-emerald-600'}`}>●</span>
                            <div>{renderFormattedText(trimmed.substring(2), isUser)}</div>
                          </div>
                        );
                      }
                      if (trimmed.startsWith('|')) {
                          // Simple Table rendering for estimations
                          return <pre key={i} className="overflow-x-auto text-xs font-mono bg-gray-50 p-2 rounded border border-gray-200 text-gray-700">{line}</pre>
                      }
                      if (trimmed === '') return <div key={i} className="h-2"></div>;
                      return <div key={i}>{renderFormattedText(line, isUser)}</div>;
                    })}
                  </div>

                  {/* DOWNLOAD CARDS */}
                  {msg.files && msg.files.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-gray-100 grid gap-2">
                          {msg.files.map((file, idx) => (
                                  <div key={idx} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                                      <div className="p-2 bg-white rounded shadow-sm">
                                          {getSourceIcon(file.type as any)}
                                      </div>
                                      <div className="flex-1 min-w-0">
                                          <h4 className="font-semibold text-gray-800 text-xs truncate">{file.name}</h4>
                                          <p className="text-[10px] text-gray-500 truncate">{file.description}</p>
                                      </div>
                                      <Download className="w-4 h-4 text-emerald-500 cursor-pointer hover:scale-110" onClick={() => downloadBlob('data:text/plain;base64,', file.name)} /> 
                                  </div>
                          ))}
                      </div>
                  )}
                </div>
              </div>

              {isUser && (
                <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-gray-600 shrink-0 mt-1">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          );
        })}
        
        {isLoading && (
          <div className="flex gap-3 justify-start animate-pulse">
            <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 shrink-0">
                <Bot className="w-4 h-4" />
            </div>
            <div className="bg-white border border-gray-100 p-4 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
              <span className="text-sm text-gray-500">Analyzing & Rendering...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="bg-white border-t border-gray-100">
        
        {/* Attachment Preview */}
        {attachment && (
            <div className="px-4 pt-3 pb-1 flex items-center gap-3">
                <div className="relative group">
                    <img src={attachment} className="h-16 w-16 object-cover rounded-lg border border-emerald-200 shadow-sm" alt="Upload" />
                    <button 
                        onClick={removeAttachment}
                        className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 shadow-md hover:bg-red-600 transition-colors"
                    >
                        <X className="w-3 h-3" />
                    </button>
                </div>
                <div className="text-xs text-emerald-600 font-medium animate-pulse">
                    Image attached. Ask to "Render" to see a design!
                </div>
            </div>
        )}

        {/* Quick Replies */}
        {!isLoading && !attachment && quickReplies.length > 0 && (
          <div className="px-4 py-2 flex gap-2 overflow-x-auto scrollbar-hide border-b border-gray-50">
            {quickReplies.map((reply) => (
              <button
                key={reply.id}
                onClick={() => handleSend(reply.text)}
                className="whitespace-nowrap px-3 py-1 bg-gray-50 hover:bg-emerald-50 border border-gray-200 hover:border-emerald-200 text-xs font-medium text-gray-600 hover:text-emerald-700 rounded-full transition-colors"
              >
                {reply.text}
              </button>
            ))}
          </div>
        )}

        <div className="p-4">
          <div className="relative flex items-center gap-2">
            <button 
                onClick={() => fileInputRef.current?.click()}
                className={`p-3 rounded-xl transition-all border border-transparent ${attachment ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                title="Attach Image"
            >
                <Paperclip className="w-5 h-5" />
                <input 
                    type="file" 
                    ref={fileInputRef} 
                    className="hidden" 
                    accept="image/*"
                    onChange={handleFileSelect}
                />
            </button>

            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={attachment ? "Describe how to place planters..." : "Ask about prices, models, or upload a photo..."}
              className="w-full pl-4 pr-12 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:bg-white outline-none transition-all text-sm"
            />
            
            <button
              onClick={() => handleSend()}
              disabled={(!inputValue.trim() && !attachment) || isLoading}
              className={`absolute right-2 p-2 rounded-lg transition-all ${
                (!inputValue.trim() && !attachment) || isLoading
                  ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-md'
              }`}
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatInterface;
