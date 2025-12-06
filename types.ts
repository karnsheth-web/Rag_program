
export type Company = 'Credo' | 'Grootze';

export interface Document {
  id: string;
  title: string;
  type: 'PDF' | 'Sheet' | 'Web' | 'Text' | 'Video' | 'Image' | 'Drive';
  company: Company;
  content: string;
  dateAdded: string;
  imageData?: string; // Base64 string for displaying the image
  fileData?: string;  // Base64 string of the original file for exact retrieval
}

export interface QuickReply {
  id: string;
  text: string;
}

export interface Source {
  file: string;
  location: string; // e.g., "Page 4" or "Row 10"
}

export interface FileAttachment {
  name: string;
  type: 'pdf' | 'excel' | 'image' | 'video' | 'other';
  description: string;
  docId: string; // Reference to the Document ID
}

export interface ChatResponse {
  answer: string;
  sources: Source[];
  files?: FileAttachment[]; // Files to be rendered as download cards
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[];
  files?: FileAttachment[];
  timestamp: number;
  isStreaming?: boolean;
  attachment?: string; // Base64 string of user uploaded image
}

export interface SearchResult {
  docId: string;
  score: number;
  snippet: string;
}
