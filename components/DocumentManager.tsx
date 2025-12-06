import React, { useState, useRef, useEffect } from 'react';
import { Document, Company, QuickReply } from '../types';
import { INITIAL_DOCUMENTS } from '../constants';
import { analyzeMediaContent, analyzeWebContent } from '../services/geminiService';
import { FileText, Database, Plus, Trash2, Globe, FileSpreadsheet, Upload, AlertCircle, Edit, X, Check, RotateCcw, Download, UploadCloud, Loader2, Image as ImageIcon, Video as VideoIcon, Link as LinkIcon, Layers, HardDrive, Building2, Settings, MessageSquarePlus, FileDown, Paperclip, Share2, HelpCircle, Terminal, FolderUp, RefreshCw, Server, CloudUpload, CloudDownload, Copy, CheckCheck, MoveRight, Zap } from 'lucide-react';
// @ts-ignore
import * as pdfjsLib from 'pdfjs-dist';
// @ts-ignore
import * as XLSX from 'xlsx';
// @ts-ignore
import { jsPDF } from 'jspdf';
// @ts-ignore
import { set } from 'idb-keyval';

// Initialize PDF Worker - Updated to match v5.4.449 to prevent version mismatch errors
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.449/build/pdf.worker.min.mjs';

interface DocumentManagerProps {
  documents: Document[];
  setDocuments: React.Dispatch<React.SetStateAction<Document[]>>;
  quickReplies: QuickReply[];
  setQuickReplies: React.Dispatch<React.SetStateAction<QuickReply[]>>;
  cloudUrl?: string;
  onForceRefresh?: () => void;
}

interface DriveConfig {
  clientId: string;
  apiKey: string;
}

interface BackupData {
  documents: Document[];
  quickReplies: QuickReply[];
  lastUpdated?: number;
}

const DocumentManager: React.FC<DocumentManagerProps> = ({ documents, setDocuments, quickReplies, setQuickReplies, cloudUrl, onForceRefresh }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStatus, setProcessingStatus] = useState('');
  const [pendingImport, setPendingImport] = useState<BackupData | null>(null);
  const [showQuickReplyModal, setShowQuickReplyModal] = useState(false);
  const [newQuickReplyText, setNewQuickReplyText] = useState('');
  const [showDeployHelp, setShowDeployHelp] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState('');
  
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [docCompany, setDocCompany] = useState<Company>('Credo');
  const [docType, setDocType] = useState<Document['type']>('Text');
  const [videoLink, setVideoLink] = useState(''); 
  const [webUrl, setWebUrl] = useState('');
  const [pendingImageData, setPendingImageData] = useState<string | undefined>(undefined);
  const [pendingFileData, setPendingFileData] = useState<string | undefined>(undefined);
  
  // Google Drive State
  const [showDriveConfig, setShowDriveConfig] = useState(false);
  const [driveConfig, setDriveConfig] = useState<DriveConfig>(() => {
    const saved = localStorage.getItem('credo_drive_config');
    return saved ? JSON.parse(saved) : { clientId: '', apiKey: '' };
  });
  const [tempClientId, setTempClientId] = useState(driveConfig.clientId);
  const [tempApiKey, setTempApiKey] = useState(driveConfig.apiKey);
  const [pickerInited, setPickerInited] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Hardcoded bucket from user screenshot to ensure commands work
  const bucketName = 'ai-studio-bucket-403036083980-us-west1';
  // Distinct filename for upload to avoid "wrong file" issues in Downloads folder
  const uploadFileName = 'knowledge_base_UPDATE.json';
  // Updated target filename to match what the user is uploading
  const targetFileName = 'knowledge_base_MAIN.json';

  const resetForm = () => {
    setDocTitle('');
    setDocContent('');
    setDocType('Text');
    setVideoLink('');
    setWebUrl('');
    setPendingImageData(undefined);
    setPendingFileData(undefined);
    setEditingId(null);
    setIsAdding(false);
    setIsProcessing(false);
    setProcessingStatus('');
    // Always reset to Credo
    setDocCompany('Credo');
  };

  const handleCopyCommands = () => {
    // This command block handles everything: DELETE OLD, Upload NEW, Public Access, CORS
    // Added '|| true' to rm command to prevent error if file doesn't exist yet
    const commands = `
# 1. HARD RESET: Delete old file (ignores error if missing)
gcloud storage rm gs://${bucketName}/${targetFileName} || true

# 2. Upload the NEW file (Renaming during upload)
# IMPORTANT: Ensure '${uploadFileName}' is in this folder!
gcloud storage cp ${uploadFileName} gs://${bucketName}/${targetFileName} --cache-control="no-store,max-age=0"

# 3. Make the file public
gcloud storage objects update gs://${bucketName}/${targetFileName} --add-acl-grant=entity=AllUsers,role=READER

# 4. Apply CORS (For automatic updates)
echo '[{"origin": ["*"],"method": ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS"],"responseHeader": ["Content-Type", "Authorization", "x-goog-resumable"],"maxAgeSeconds": 3600}]' > cors.json
gcloud storage buckets update gs://${bucketName} --cors-file=cors.json

echo "✅ Database Hard Reset Complete."
`;
    navigator.clipboard.writeText(commands.trim());
    setCopyFeedback('Copied!');
    setTimeout(() => setCopyFeedback(''), 2000);
  };

  // --- Utility: Read File as Base64 ---
  const readFileAsBase64 = (file: File | Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // --- Utility: Resize Image to prevent LocalStorage Overflow ---
  const resizeImage = (file: File | Blob, maxWidth = 800, quality = 0.6): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;

          if (width > maxWidth) {
            height = (height * maxWidth) / width;
            width = maxWidth;
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = (error) => reject(error);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  // --- Quick Reply Logic ---
  const handleAddQuickReply = () => {
    if (!newQuickReplyText.trim()) return;
    const newReply: QuickReply = {
      id: Date.now().toString(),
      text: newQuickReplyText.trim()
    };
    setQuickReplies(prev => [...prev, newReply]);
    setNewQuickReplyText('');
  };

  const handleDeleteQuickReply = (id: string) => {
    setQuickReplies(prev => prev.filter(r => r.id !== id));
  };


  // --- Google Drive / Cloud Logic ---
  const saveDriveConfig = () => {
    const newConfig = { clientId: tempClientId, apiKey: tempApiKey };
    setDriveConfig(newConfig);
    localStorage.setItem('credo_drive_config', JSON.stringify(newConfig));
    setShowDriveConfig(false);
  };

  const handleDrivePicker = () => {
    if (!driveConfig.clientId || !driveConfig.apiKey) {
      setShowDriveConfig(true);
      return;
    }
    
    setIsProcessing(true);
    setProcessingStatus('Connecting to Google Drive...');

    const gapi = (window as any).gapi;
    const google = (window as any).google;

    if (!gapi || !google) {
      alert("Google API scripts not loaded. Please refresh the page.");
      setIsProcessing(false);
      return;
    }

    // 1. Load Picker API
    gapi.load('client:picker', async () => {
      try {
        await gapi.client.init({ apiKey: driveConfig.apiKey, discoveryDocs: ["https://www.googleapis.com/discovery/v1/apis/drive/v3/rest"] });
        
        // 2. Request Auth Token
        const tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: driveConfig.clientId,
          scope: 'https://www.googleapis.com/auth/drive.readonly',
          callback: (response: any) => {
            if (response.error !== undefined) {
               console.error(response);
               setIsProcessing(false);
               alert("Google Auth Failed: " + response.error);
               return;
            }
            setAccessToken(response.access_token);
            createPicker(response.access_token);
          },
        });

        // Trigger auth popup if no valid token
        tokenClient.requestAccessToken({ prompt: '' });

      } catch (err) {
        console.error(err);
        setIsProcessing(false);
        alert("Failed to initialize Google Client. Check your API Key.");
      }
    });
  };

  const createPicker = (token: string) => {
    const google = (window as any).google;
    if (pickerInited && token) return; // prevent double open

    const view = new google.picker.View(google.picker.ViewId.DOCS);
    view.setMimeTypes("application/pdf,application/vnd.google-apps.document,application/vnd.google-apps.spreadsheet,image/png,image/jpeg,text/plain");

    const picker = new google.picker.PickerBuilder()
      .enableFeature(google.picker.Feature.NAV_HIDDEN)
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setDeveloperKey(driveConfig.apiKey)
      .setAppId(driveConfig.clientId)
      .setOAuthToken(token)
      .addView(view)
      .setCallback(pickerCallback)
      .build();

    picker.setVisible(true);
    setPickerInited(true);
  };

  const pickerCallback = async (data: any) => {
    const google = (window as any).google;
    setIsProcessing(false); // Reset generic processing
    
    if (data[google.picker.Response.ACTION] == google.picker.Action.PICKED) {
      const docs = data[google.picker.Response.DOCUMENTS];
      processDriveFiles(docs);
    }
  };

  const processDriveFiles = async (driveFiles: any[]) => {
    setIsProcessing(true);
    const newDocs: Document[] = [];
    const gapi = (window as any).gapi;

    for (let i = 0; i < driveFiles.length; i++) {
        const file = driveFiles[i];
        setProcessingStatus(`Downloading ${i+1} of ${driveFiles.length}: ${file.name}`);
        
        try {
            const fileId = file.id;
            const mimeType = file.mimeType;
            let content = '';
            let imageData: string | undefined = undefined;
            let fileData: string | undefined = undefined;
            let type: Document['type'] = 'Drive';

            let response;
            if (mimeType.includes('google-apps.document')) {
                response = await gapi.client.drive.files.export({ fileId: fileId, mimeType: 'text/plain' });
                content = response.body;
                type = 'Text';
            } else if (mimeType.includes('google-apps.spreadsheet')) {
                 response = await gapi.client.drive.files.export({ fileId: fileId, mimeType: 'text/csv' });
                 content = response.body;
                 type = 'Sheet';
            } else {
                response = await gapi.client.drive.files.get({ fileId: fileId, alt: 'media' }, { responseType: 'arraybuffer' });
                const blob = new Blob([response.body], { type: mimeType });
                
                if (blob.size < 10 * 1024 * 1024) {
                    fileData = await readFileAsBase64(blob);
                }

                if (mimeType.includes('pdf')) {
                    content = await extractTextFromPDF(response.body);
                    type = 'PDF';
                } else if (mimeType.includes('image')) {
                    imageData = await resizeImage(blob);
                    content = await analyzeMediaContent({ data: imageData, mimeType: 'image/jpeg' }, 'Image');
                    type = 'Image';
                } else {
                    const decoder = new TextDecoder();
                    content = decoder.decode(response.body);
                }
            }

            if (content) {
                newDocs.push({
                    id: Date.now().toString() + i,
                    title: file.name,
                    content: content,
                    company: 'Credo',
                    type: type,
                    dateAdded: new Date().toISOString().split('T')[0],
                    imageData: imageData,
                    fileData: fileData 
                });
            }

        } catch (e) {
            console.error(`Failed to process Drive file ${file.name}`, e);
        }
    }

    setDocuments(prev => [...prev, ...newDocs]);
    setIsProcessing(false);
    setProcessingStatus('');
    resetForm();
  };


  const handleAnalysis = async () => {
      setIsProcessing(true);
      
      try {
          let result = '';
          
          if (docType === 'Video' && videoLink) {
              setProcessingStatus('Analyzing video link...');
              result = await analyzeMediaContent(videoLink, 'Link');
          } else if (docType === 'Web' && webUrl) {
              setProcessingStatus('Researching website content...');
              result = await analyzeWebContent(webUrl, 'Web');
          }

          if (result.startsWith("Error") || result.startsWith("Could not extract")) {
              alert(result);
          } else if (result.length < 50) {
              alert("Warning: The analyzed content is very short. Please verify the URL or try manually copying the content.");
              setDocContent(result);
          } else {
              setDocContent(result);
          }
      } catch (e) {
          console.error(e);
          alert("Analysis failed. Please check the URL and try again.");
      } finally {
          setIsProcessing(false);
          setProcessingStatus('');
      }
  };

  const handleSave = async () => {
    if (!docTitle || !docContent) {
        alert("Please provide a title and content.");
        return;
    }

    if (editingId) {
      setDocuments(prev => prev.map(doc => {
        if (doc.id === editingId) {
          return {
            ...doc,
            title: docTitle,
            content: docContent,
            company: 'Credo',
            type: docType,
            imageData: pendingImageData || doc.imageData,
            fileData: pendingFileData || doc.fileData
          };
        }
        return doc;
      }));
    } else {
      const newDoc: Document = {
        id: Date.now().toString(),
        title: docTitle,
        content: docContent,
        company: 'Credo',
        type: docType,
        dateAdded: new Date().toISOString().split('T')[0],
        imageData: pendingImageData,
        fileData: pendingFileData
      };
      setDocuments(prev => [...prev, newDoc]);
    }
    
    resetForm();
  };

  const handleEdit = (doc: Document) => {
    setDocTitle(doc.title);
    setDocContent(doc.content);
    setDocCompany(doc.company);
    setDocType(doc.type);
    setPendingImageData(doc.imageData);
    setPendingFileData(doc.fileData);
    setEditingId(doc.id);
    setIsAdding(true);
  };

  const requestDelete = (id: string) => {
    setDeleteConfirmId(id);
    setTimeout(() => {
      setDeleteConfirmId((current) => current === id ? null : current);
    }, 3000);
  };

  const confirmDelete = (id: string) => {
    setDocuments(prev => prev.filter(d => d.id !== id));
    if (editingId === id) {
      resetForm();
    }
    setDeleteConfirmId(null);
  };
  
  const handleResetDefaults = () => {
    setDocuments(INITIAL_DOCUMENTS);
    setShowResetConfirm(false);
  };

  const handleDownload = (doc: Document) => {
    const docName = doc.title || 'document';
    
    if (doc.fileData) {
        const link = document.createElement('a');
        link.href = doc.fileData;
        link.download = docName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
    }

    if (doc.type === 'Image' && doc.imageData) {
        const link = document.createElement('a');
        link.href = doc.imageData;
        link.download = docName.endsWith('.jpg') || docName.endsWith('.png') ? docName : `${docName}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
    }

    const pdf = new jsPDF();
    
    pdf.setFontSize(18);
    pdf.setTextColor(40, 40, 40);
    pdf.text(docName, 10, 15);
    
    pdf.setFontSize(10);
    pdf.setTextColor(100, 100, 100);
    pdf.text(`Source: ${doc.company} | Type: ${doc.type} | Added: ${doc.dateAdded}`, 10, 22);
    
    pdf.setDrawColor(200, 200, 200);
    pdf.line(10, 25, 200, 25);
    
    let y = 35;
    const pageHeight = pdf.internal.pageSize.getHeight();

    pdf.setFontSize(11);
    pdf.setTextColor(0, 0, 0);
    
    const splitText = pdf.splitTextToSize(doc.content, 190);
    
    for (let i = 0; i < splitText.length; i++) {
        if (y > pageHeight - 15) {
            pdf.addPage();
            y = 15;
        }
        pdf.text(splitText[i], 10, y);
        y += 7;
    }
    
    pdf.save(`${docName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.pdf`);
  };

  // --- AUTOMATIC CLOUD SYNC ---
  const handleDirectCloudSync = async () => {
    // 1. Sync to LocalDB immediately
    set('credo_documents', documents);

    // 2. Check Config
    if (!driveConfig.clientId) {
        // If no config, we can't do auto-sync, so show the manual method but ask for config
        setShowDriveConfig(true); 
        return;
    }

    setIsProcessing(true);
    setProcessingStatus('Authorizing with Google...');

    const callback = async (response: any) => {
        if (response.error) {
            alert('Authorization Failed: ' + response.error);
            setIsProcessing(false);
            return;
        }

        const accessToken = response.access_token;
        setProcessingStatus('Uploading to Cloud Bucket...');

        // Prepare Data
        const backupData: BackupData = {
          documents: documents,
          quickReplies: quickReplies,
          lastUpdated: Date.now()
        };
        const blob = new Blob([JSON.stringify(backupData)], { type: 'application/json' });

        try {
            // Upload to GCS using JSON API
            // This requires CORS to be set on the bucket to allow POST/PUT
            const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${bucketName}/o?uploadType=media&name=${targetFileName}`;
            
            const res = await fetch(uploadUrl, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                },
                body: blob
            });

            if (res.ok) {
                alert('✅ Cloud Database Updated Successfully!');
                // Trigger refresh if passed
                if (onForceRefresh) onForceRefresh();
            } else {
                const errText = await res.text();
                // Check for CORS specific error hint
                if (res.status === 0 || errText.includes('Cors') || errText.includes('Access-Control')) {
                     alert("⚠️ Automatic Upload failed due to CORS settings.\n\nPlease open the 'Help' menu (bottom right) and run the ONE-TIME setup command in your terminal.");
                     setShowDeployHelp(true);
                } else {
                     console.error("Upload Error:", errText);
                     alert(`Upload failed: ${res.status} ${res.statusText}`);
                     // Fallback to manual
                     handleManualDownloadFallback();
                }
            }
        } catch (error: any) {
            console.error(error);
            alert("Upload Error: " + error.message + "\n\nFalling back to manual download.");
            handleManualDownloadFallback();
        } finally {
            setIsProcessing(false);
            setProcessingStatus('');
        }
    };

    // Trigger OAuth
    const google = (window as any).google;
    const tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: driveConfig.clientId,
        scope: 'https://www.googleapis.com/auth/devstorage.read_write',
        callback: callback,
    });
    tokenClient.requestAccessToken({ prompt: '' });
  };

  const handleManualDownloadFallback = () => {
      const backupData: BackupData = {
          documents: documents,
          quickReplies: quickReplies,
          lastUpdated: Date.now()
      };
      
      const dataStr = JSON.stringify(backupData);
      const blob = new Blob([dataStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = uploadFileName; 
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setShowDeployHelp(true);
  };

  const handleImportDB = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const json = JSON.parse(text);
        
        if (json.documents && Array.isArray(json.documents)) {
             setPendingImport({
                 documents: json.documents,
                 quickReplies: Array.isArray(json.quickReplies) ? json.quickReplies : []
             });
        }
        else if (Array.isArray(json)) {
           if (json.length > 0 && (!json[0].id || !json[0].title)) {
             alert("Invalid backup file format.");
             return;
           }
           setPendingImport({ 
               documents: json, 
               quickReplies: quickReplies 
           });
        } 
        else {
           alert("Invalid backup file format.");
        }
      } catch (err) {
        console.error(err);
        alert("Failed to parse backup file.");
      }
    };
    reader.readAsText(file);
    e.target.value = ''; 
  };
  
  const confirmImport = () => {
    if (pendingImport) {
      setDocuments(pendingImport.documents);
      if (pendingImport.quickReplies && pendingImport.quickReplies.length > 0) {
          setQuickReplies(pendingImport.quickReplies);
      }
      setPendingImport(null);
      setIsAdding(false);
    }
  };

  // --- Parsing Logic ---
  const extractTextFromPDF = async (arrayBuffer: ArrayBuffer): Promise<string> => {
    try {
      // Safety check for library loading
      if (!pdfjsLib) throw new Error("PDF Library not loaded");

      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let fullText = "";
      
      for (let i = 1; i <= pdf.numPages; i++) {
        setProcessingStatus(`Processing Page ${i} of ${pdf.numPages}...`);
        
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        // @ts-ignore
        const textItems = textContent.items.map((item: any) => item.str);
        const pageText = textItems.join(' ');
        
        if (pageText.length < 50) {
           setProcessingStatus(`OCR Analyzing Page ${i} of ${pdf.numPages}...`);
           
           // @ts-ignore
           const viewport = page.getViewport({ scale: 1.5 });
           const canvas = document.createElement('canvas');
           const context = canvas.getContext('2d');
           canvas.height = viewport.height;
           canvas.width = viewport.width;

           if (context) {
             // @ts-ignore
             await page.render({ canvasContext: context, viewport: viewport }).promise;
             const base64Data = canvas.toDataURL('image/jpeg');
             
             const ocrResult = await analyzeMediaContent(
                { data: base64Data, mimeType: 'image/jpeg' }, 
                'Image'
             );
             
             fullText += `--- Page ${i} (Visual Analysis) ---\n${ocrResult}\n\n`;
           }
        } else {
           fullText += `--- Page ${i} ---\n${pageText}\n\n`;
        }
      }
      return fullText;
    } catch (error) {
      console.error(error);
      throw new Error("Failed to parse PDF: " + (error as any).message);
    }
  };

  const extractTextFromExcel = async (arrayBuffer: ArrayBuffer): Promise<string> => {
    try {
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      let fullText = "";
      workbook.SheetNames.forEach((sheetName: string) => {
        const sheet = workbook.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        if (csv.trim().length > 0) fullText += `--- Sheet: ${sheetName} ---\n${csv}\n\n`;
      });
      return fullText;
    } catch (error) {
      throw new Error("Failed to parse Excel file.");
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    try {
        setIsProcessing(true);
        const newDocs: Document[] = [];
        const failedFiles: string[] = [];
        
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            setProcessingStatus(`Processing ${i + 1} of ${files.length}: ${file.name}`);
            
            try {
                // Size Check
                if (file.size > 10 * 1024 * 1024) {
                    console.warn(`File ${file.name} is too large (>10MB). Skipping binary storage.`);
                }

                const name = file.name.toLowerCase();
                let type: Document['type'] = 'Text';
                let content = '';
                let imageData: string | undefined = undefined;
                let fileData: string | undefined = undefined;
                
                // Read File Data (if small enough)
                if (file.size < 10 * 1024 * 1024) {
                    fileData = await readFileAsBase64(file);
                }

                if (name.endsWith('.csv') || name.endsWith('.xlsx') || name.endsWith('.xls')) type = 'Sheet';
                else if (name.endsWith('.pdf')) type = 'PDF';
                else if (name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.png') || name.endsWith('.webp')) type = 'Image';
                else if (name.endsWith('.mp4') || name.endsWith('.webm') || name.endsWith('.mov')) type = 'Video';

                if (type === 'Image') {
                    imageData = await resizeImage(file);
                    content = await analyzeMediaContent(
                    { data: imageData, mimeType: 'image/jpeg' }, 
                    'Image'
                    );
                } else if (type === 'PDF') {
                    const arrayBuffer = await file.arrayBuffer();
                    content = await extractTextFromPDF(arrayBuffer);
                } else if (type === 'Sheet') {
                    const arrayBuffer = await file.arrayBuffer();
                    content = await extractTextFromExcel(arrayBuffer);
                } else if (type === 'Video') {
                    continue; // Skip video bulk for now or handle separately
                } else {
                    content = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = (e) => resolve(e.target?.result as string);
                        reader.onerror = reject;
                        reader.readAsText(file);
                    });
                }

                if (content) {
                    newDocs.push({
                        id: Date.now().toString() + i,
                        title: file.name,
                        content: content,
                        company: 'Credo', 
                        type: type === 'Image' && imageData ? 'Image' : (type === 'PDF' || type === 'Sheet') ? type : 'Drive', 
                        dateAdded: new Date().toISOString().split('T')[0],
                        imageData: imageData,
                        fileData: fileData 
                    });
                }
            } catch (err) {
                console.error(`Failed to process ${file.name}`, err);
                failedFiles.push(file.name);
            }
        }

        if (failedFiles.length > 0) {
            alert(`Failed to process the following files:\n${failedFiles.join('\n')}\nPlease check if they are valid or corrupted.`);
        }

        if (newDocs.length > 0) {
            // Bulk upload case
            if (files.length > 1 || (files.length === 1 && newDocs.length === 1 && !editingId)) {
                setDocuments(prev => [...prev, ...newDocs]);
            }
            
            // Single File Flow (Review Mode) - Only if 1 file and user wants to review
            if (files.length === 1 && newDocs.length === 1) {
                const doc = newDocs[0];
                setDocTitle(doc.title);
                setDocContent(doc.content);
                setDocType(doc.type);
                setPendingImageData(doc.imageData);
                setPendingFileData(doc.fileData);
            }
            
            setIsProcessing(false);
            setProcessingStatus('');
            
            // Clear input
            if (fileInputRef.current) fileInputRef.current.value = '';
        } else {
             setIsProcessing(false);
             setProcessingStatus('');
        }

    } catch (error) {
        console.error("File upload error:", error);
        alert("An error occurred while processing the file.");
        setIsProcessing(false);
    } 
  };

  const getIcon = (type: Document['type']) => {
    switch (type) {
      case 'PDF': return <FileText className="w-5 h-5 text-red-500" />;
      case 'Sheet': return <FileSpreadsheet className="w-5 h-5 text-green-600" />;
      case 'Web': return <Globe className="w-5 h-5 text-blue-500" />;
      case 'Image': return <ImageIcon className="w-5 h-5 text-purple-500" />;
      case 'Video': return <VideoIcon className="w-5 h-5 text-pink-500" />;
      case 'Drive': return <HardDrive className="w-5 h-5 text-yellow-500" />;
      default: return <FileText className="w-5 h-5 text-gray-500" />;
    }
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden relative">

      {/* CLOUD DB UPDATE MODAL */}
      {showDeployHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl p-8 relative overflow-hidden flex flex-col max-h-[90vh]">
            <button 
              onClick={() => setShowDeployHelp(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
            <h3 className="text-2xl font-bold text-gray-900 mb-2 flex items-center gap-3">
              <Zap className="w-8 h-8 text-amber-500" />
              Enable One-Click Updates
            </h3>
            <p className="text-gray-500 text-sm mb-6">Run this command <b>ONCE</b> in your terminal. This allows the browser to upload data directly to the Cloud Bucket.</p>
            
            <div className="flex-1 overflow-y-auto pr-2">
                
                <div className="space-y-6">
                    <div>
                        <div className="flex justify-between items-end mb-2">
                            <h4 className="font-semibold text-gray-900 flex items-center gap-2">
                                <Terminal className="w-4 h-4 text-gray-500"/> 
                                One-Time Configuration Command
                            </h4>
                            <button 
                                onClick={handleCopyCommands}
                                className="text-xs flex items-center gap-1.5 bg-blue-100 hover:bg-blue-200 text-blue-700 px-3 py-1.5 rounded-md font-medium transition-colors"
                            >
                                {copyFeedback ? <CheckCheck className="w-3 h-3"/> : <Copy className="w-3 h-3"/>}
                                {copyFeedback || "Copy Command"}
                            </button>
                        </div>
                        
                        <div className="bg-slate-900 text-green-400 p-4 rounded-lg font-mono text-xs overflow-x-auto border border-slate-700 shadow-inner relative group">
                            <pre className="whitespace-pre-wrap leading-relaxed">
{`# 1. HARD RESET & CORS SETUP (For Automatic Browser Uploads)
echo '[{"origin": ["*"],"method": ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS"],"responseHeader": ["Content-Type", "Authorization", "x-goog-resumable"],"maxAgeSeconds": 3600}]' > cors.json
gcloud storage buckets update gs://${bucketName} --cors-file=cors.json

# 2. Reset File (Optional)
gcloud storage rm gs://${bucketName}/${targetFileName} || true
gcloud storage cp ${uploadFileName} gs://${bucketName}/${targetFileName} --cache-control="no-store,max-age=0"
gcloud storage objects update gs://${bucketName}/${targetFileName} --add-acl-grant=entity=AllUsers,role=READER

echo "✅ One-Click Setup Complete."`}
                            </pre>
                        </div>
                    </div>
                </div>
            </div>
            
            <div className="mt-6 pt-4 border-t border-gray-100 flex justify-end">
                <button onClick={() => setShowDeployHelp(false)} className="px-6 py-2 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200 mr-2">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* DRIVE CONFIG MODAL */}
      {showDriveConfig && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 relative overflow-hidden">
            <button 
              onClick={() => setShowDriveConfig(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex flex-col items-center mb-6">
              <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mb-3 text-blue-600">
                <Settings className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-gray-900">Google Access Setup</h3>
              <p className="text-sm text-gray-500 text-center mt-2">Enter your API details to enable Cloud Database updates and Drive integration.</p>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Client ID</label>
                <input
                  type="text"
                  value={tempClientId}
                  onChange={(e) => setTempClientId(e.target.value)}
                  placeholder="e.g., 12345...apps.googleusercontent.com"
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">API Key</label>
                <input
                  type="text"
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                  placeholder="e.g., AIzaSy..."
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                />
              </div>
              <button 
                onClick={saveDriveConfig}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-lg transition-colors mt-2"
              >
                Save Configuration
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK REPLY MODAL */}
      {showQuickReplyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 relative overflow-hidden">
            <button 
              onClick={() => setShowQuickReplyModal(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-xl font-bold text-gray-900 mb-4">Manage Quick Replies</h3>
            
            <div className="flex gap-2 mb-6">
                <input
                  type="text"
                  value={newQuickReplyText}
                  onChange={(e) => setNewQuickReplyText(e.target.value)}
                  placeholder="New question (e.g. Price of CP 10.2)"
                  className="flex-1 px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
                />
                <button onClick={handleAddQuickReply} className="bg-emerald-600 text-white px-4 py-2 rounded-lg hover:bg-emerald-700"><Plus className="w-4 h-4" /></button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
                {quickReplies.map(reply => (
                    <div key={reply.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="text-sm text-gray-700">{reply.text}</span>
                        <button onClick={() => handleDeleteQuickReply(reply.id)} className="text-red-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                    </div>
                ))}
                {quickReplies.length === 0 && <p className="text-sm text-gray-400 text-center italic">No quick replies yet.</p>}
            </div>
          </div>
        </div>
      )}

      {/* IMPORT CONFIRMATION MODAL */}
      {pendingImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-8 relative overflow-hidden text-center">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4 text-blue-600">
              <UploadCloud className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">Import Data?</h3>
            <p className="text-sm text-gray-500 mb-6">
              This will overwrite your current workspace with <b>{pendingImport.documents.length} documents</b>.
            </p>
            <div className="flex gap-3 justify-center">
              <button 
                onClick={() => setPendingImport(null)}
                className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                Cancel
              </button>
              <button 
                onClick={confirmImport}
                className="px-4 py-2 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-lg shadow-lg shadow-blue-500/20"
              >
                Confirm Import
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* Header Actions */}
      <div className="p-4 border-b border-gray-100 flex justify-end items-center bg-gray-50">
        {!isAdding && (
          <div className="flex gap-2">
            
            {/* Action Bar */}
            <div className="flex items-center gap-2 mr-4 bg-white p-1 rounded-lg border border-gray-100 shadow-sm">
                <button onClick={() => setShowQuickReplyModal(true)} className="p-2 text-gray-600 hover:text-emerald-700 hover:bg-gray-50 rounded-md transition-all relative group" title="Manage Quick Replies">
                   <MessageSquarePlus className="w-4 h-4" />
                </button>
                
                <button onClick={() => setShowDeployHelp(true)} className="p-2 text-amber-600 hover:bg-amber-50 rounded-md transition-all relative group" title="One-Click Update Setup">
                    <HelpCircle className="w-4 h-4" />
                </button>

                {onForceRefresh && (
                    <button onClick={onForceRefresh} className="p-2 text-blue-600 hover:bg-blue-50 rounded-md transition-all" title="Force Pull from Cloud Storage">
                        <CloudDownload className="w-4 h-4" />
                    </button>
                )}
                
                <label className="flex items-center gap-2 bg-gray-50 text-gray-600 px-3 py-1.5 rounded-md text-sm font-medium hover:bg-gray-100 cursor-pointer border border-gray-200 transition-colors" title="Restore Database Backup">
                    <FolderUp className="w-4 h-4" />
                    <span>Import Backup</span>
                    <input type="file" className="hidden" accept=".json" onChange={handleImportDB} />
                </label>

                <button onClick={handleDirectCloudSync} className="flex items-center gap-2 bg-blue-50 text-blue-700 px-3 py-1.5 rounded-md text-sm font-medium hover:bg-blue-100 cursor-pointer border border-blue-200 transition-colors" title="Directly Update Cloud DB">
                    <CloudUpload className="w-4 h-4" />
                    <span>Update Cloud DB</span>
                </button>
            </div>

            {showResetConfirm ? (
                 <button onClick={handleResetDefaults} className="bg-red-100 hover:bg-red-200 text-red-700 px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2">
                   <RotateCcw className="w-4 h-4" /> Confirm?
                 </button>
            ) : (
                <button onClick={() => setShowResetConfirm(true)} onMouseLeave={() => setTimeout(() => setShowResetConfirm(false), 2000)} className="bg-white border border-gray-200 hover:bg-gray-50 text-gray-600 px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2">
                  <RotateCcw className="w-4 h-4" /> Clear
                </button>
            )}

            <button onClick={() => setIsAdding(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 shadow-sm">
              <Plus className="w-4 h-4" /> Add Document
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-auto p-6">
        {/* EDIT/ADD DOCUMENT FORM */}
        {isAdding && (
          <div className="mb-8 bg-emerald-50 border border-emerald-100 p-6 rounded-xl animate-in fade-in slide-in-from-top-4 relative">
             <button onClick={resetForm} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                      <label className="block text-xs font-medium text-emerald-800 mb-1">Document Title</label>
                      <input 
                        type="text" 
                        value={docTitle} 
                        onChange={(e) => setDocTitle(e.target.value)} 
                        placeholder="e.g. New Pricing Policy"
                        className="w-full px-4 py-2 border border-emerald-200 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
                      />
                  </div>
                  <div>
                      <label className="block text-xs font-medium text-emerald-800 mb-1">Type</label>
                      <select 
                        value={docType} 
                        onChange={(e) => setDocType(e.target.value as any)}
                        className="w-full px-4 py-2 border border-emerald-200 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none text-sm bg-white"
                      >
                          <option value="Text">Text / Manual Entry</option>
                          <option value="Sheet">Spreadsheet (Excel/CSV)</option>
                          <option value="PDF">PDF Document</option>
                          <option value="Web">Website / URL</option>
                          <option value="Image">Image (Product/Diagram)</option>
                          <option value="Video">Video File</option>
                          <option value="Drive">Google Drive (File)</option>
                      </select>
                  </div>
              </div>

              {/* REMOVED COMPANY SELECTOR - Defaulting to Credo invisibly */}
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
                  {/* Option 1: File Upload (Bulk) */}
                  <div 
                      className={`p-6 bg-white border-2 border-dashed ${isProcessing ? 'border-gray-300 bg-gray-50 cursor-wait' : 'border-emerald-300 hover:bg-emerald-50 cursor-pointer'} rounded-lg flex flex-col items-center justify-center text-center transition-all col-span-1 lg:col-span-2`}
                      onClick={() => !isProcessing && fileInputRef.current?.click()}
                  >
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      className="hidden" 
                      accept=".txt,.md,.json,.csv,.log,.pdf,.xlsx,.xls,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
                      onChange={handleFileUpload}
                      disabled={isProcessing}
                      multiple 
                    />
                    {isProcessing ? (
                      <>
                        <Loader2 className="w-8 h-8 text-emerald-600 mb-2 animate-spin" />
                        <p className="text-sm font-medium text-emerald-800">{processingStatus || "Processing..."}</p>
                      </>
                    ) : (
                      <>
                        <div className="flex gap-2">
                            <Upload className="w-8 h-8 text-emerald-400 mb-2" />
                            <Layers className="w-8 h-8 text-emerald-400 mb-2" />
                        </div>
                        <p className="text-sm font-medium text-emerald-800">Upload Files / Bulk Import</p>
                        <p className="text-xs text-emerald-600 mt-1">Support for PDF, Excel, Images, and Text files</p>
                      </>
                    )}
                  </div>

                  {/* Option 2: Specialized Inputs */}
                  <div className="space-y-3 col-span-1">
                      {docType === 'Web' && (
                          <div className="bg-white p-4 rounded-lg border border-emerald-100">
                              <label className="block text-xs font-medium text-emerald-800 mb-1">Website URL</label>
                              <div className="flex gap-2">
                                <input 
                                    type="text" 
                                    value={webUrl}
                                    onChange={(e) => setWebUrl(e.target.value)}
                                    placeholder="https://..."
                                    className="flex-1 px-3 py-2 border border-gray-200 rounded text-sm"
                                />
                                <button onClick={handleAnalysis} disabled={!webUrl || isProcessing} className="bg-purple-600 text-white px-3 py-2 rounded text-xs font-bold hover:bg-purple-700 disabled:opacity-50">
                                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin"/> : "Analyze"}
                                </button>
                              </div>
                          </div>
                      )}

                      {docType === 'Video' && (
                          <div className="bg-white p-4 rounded-lg border border-emerald-100">
                              <label className="block text-xs font-medium text-emerald-800 mb-1">Video Link (YouTube/Public)</label>
                              <div className="flex gap-2">
                                  <input 
                                      type="text" 
                                      value={videoLink}
                                      onChange={(e) => setVideoLink(e.target.value)}
                                      placeholder="https://youtube.com/..."
                                      className="flex-1 px-3 py-2 border border-gray-200 rounded text-sm"
                                  />
                                  <button onClick={handleAnalysis} disabled={!videoLink || isProcessing} className="bg-purple-600 text-white px-3 py-2 rounded text-xs font-bold hover:bg-purple-700 disabled:opacity-50">
                                      {isProcessing ? <Loader2 className="w-4 h-4 animate-spin"/> : "Analyze"}
                                  </button>
                              </div>
                          </div>
                      )}

                      {docType === 'Drive' && (
                          <div className="bg-white p-4 rounded-lg border border-emerald-100 flex flex-col items-center justify-center text-center h-full">
                              <button 
                                onClick={handleDrivePicker}
                                className="flex flex-col items-center gap-2 w-full h-full justify-center py-4 hover:bg-gray-50 rounded-lg transition-colors group"
                              >
                                  <div className="w-10 h-10 bg-white border border-gray-200 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform shadow-sm">
                                      <img src="https://upload.wikimedia.org/wikipedia/commons/1/12/Google_Drive_icon_%282020%29.svg" alt="Drive" className="w-6 h-6" />
                                  </div>
                                  <span className="text-sm font-medium text-gray-700 group-hover:text-blue-600">Select Files from Drive</span>
                              </button>
                          </div>
                      )}
                  </div>
              </div>

              {pendingImageData && (
                  <div className="mb-4 bg-white p-3 rounded-lg border border-emerald-200 inline-block">
                      <p className="text-xs font-bold text-emerald-700 mb-2 flex items-center gap-1"><Check className="w-3 h-3"/> Image Ready for Indexing</p>
                      <img src={pendingImageData} alt="Preview" className="h-32 object-contain rounded border border-gray-100" />
                  </div>
              )}
              
              {pendingFileData && (
                  <div className="mb-4 bg-blue-50 p-3 rounded-lg border border-blue-200 flex items-center gap-2">
                      <div className="p-2 bg-blue-100 rounded-full text-blue-600">
                          <Paperclip className="w-4 h-4" />
                      </div>
                      <div>
                          <p className="text-sm font-bold text-blue-800">Original File Attached</p>
                          <p className="text-xs text-blue-600">Users can download this exact file from the chat.</p>
                      </div>
                  </div>
              )}

              {!isProcessing && (
                  <>
                    <div className="mb-4">
                        <label className="block text-xs font-medium text-emerald-800 mb-1">Extracted Content for AI Indexing</label>
                        <textarea value={docContent} onChange={(e) => setDocContent(e.target.value)} className="w-full p-2 h-32 border border-emerald-200 rounded-lg font-mono text-sm" />
                    </div>
                    <div className="flex gap-2 justify-end">
                        <button onClick={resetForm} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800">Cancel</button>
                        <button onClick={handleSave} className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700">Save to Index</button>
                    </div>
                  </>
              )}
          </div>
        )}

        <div className="grid gap-4 pb-20">
          {documents.map((doc) => (
            <div key={doc.id} className="group bg-white p-4 rounded-xl border border-gray-200 hover:shadow-md transition-shadow flex items-start justify-between">
              <div className="flex items-start gap-4">
                <div className="p-2 bg-gray-50 rounded-lg group-hover:bg-gray-100 transition-colors relative">
                  {doc.type === 'Image' && doc.imageData ? (
                     <img src={doc.imageData} alt={doc.title} className="w-10 h-10 object-cover rounded" />
                  ) : (
                     getIcon(doc.type)
                  )}
                  {doc.fileData && (
                      <div className="absolute -bottom-1 -right-1 bg-blue-500 text-white rounded-full p-0.5 border-2 border-white shadow-sm" title="Original File Attached">
                          <Paperclip className="w-3 h-3" />
                      </div>
                  )}
                </div>
                <div>
                  <h4 className="font-semibold text-gray-900">{doc.title}</h4>
                  <div className="flex items-center gap-3 mt-1">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium bg-emerald-100 text-emerald-700`}>{doc.company}</span>
                    <span className="text-xs text-gray-500">{doc.type} • {doc.dateAdded}</span>
                  </div>
                  <p className="text-xs text-gray-400 mt-2 line-clamp-2 max-w-xl font-mono">{doc.content.substring(0, 150)}...</p>
                </div>
              </div>
              <div className={`flex gap-1 transition-opacity ${deleteConfirmId === doc.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                {deleteConfirmId === doc.id ? (
                  <button onClick={() => confirmDelete(doc.id)} className="flex items-center gap-1 bg-red-50 text-red-600 px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-red-100">Confirm?</button>
                ) : (
                  <>
                    <button onClick={() => handleDownload(doc)} className="text-gray-400 hover:text-blue-500 p-2" title="Download"><FileDown className="w-4 h-4" /></button>
                    <button onClick={() => handleEdit(doc)} className="text-gray-400 hover:text-emerald-600 p-2"><Edit className="w-4 h-4" /></button>
                    <button onClick={() => requestDelete(doc.id)} className="text-gray-400 hover:text-red-500 p-2"><Trash2 className="w-4 h-4" /></button>
                  </>
                )}
              </div>
            </div>
          ))}
          {documents.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mb-4">
                      <Database className="w-8 h-8 text-gray-300" />
                  </div>
                  <h3 className="text-gray-900 font-medium">No documents found</h3>
                  <p className="text-gray-400 text-sm mt-1 max-w-sm">This knowledge base is empty. Upload documents or import from the live server.</p>
              </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DocumentManager;