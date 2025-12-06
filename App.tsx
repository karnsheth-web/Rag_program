import React, { useState, useEffect } from 'react';
import { Document, QuickReply } from './types';
import { INITIAL_DOCUMENTS, INITIAL_QUICK_REPLIES } from './constants';
import DocumentManager from './components/DocumentManager';
import ChatInterface from './components/ChatInterface';
import { MessageSquare, Database, AlertCircle, ChevronLeft, ChevronRight, Menu, Shield, User, ArrowRight, LogOut, Lock, X, Loader2, RefreshCw, Terminal, Server, UploadCloud, FileJson, CheckCircle2, Cloud, HardDrive, AlertTriangle } from 'lucide-react';
// @ts-ignore
import { get, set } from 'idb-keyval';

type ViewMode = 'landing' | 'admin' | 'user';

// The bucket URL provided by the user - UPDATED to match the 'MAIN' filename
const CLOUD_DB_URL = 'https://storage.googleapis.com/ai-studio-bucket-403036083980-us-west1/knowledge_base_MAIN.json';

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('landing');
  const [dbError, setDbError] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  
  // Data Source Tracking
  const [dataSource, setDataSource] = useState<'cloud' | 'server' | 'local' | 'hardcoded' | 'empty'>('empty');
  const [debugLog, setDebugLog] = useState<string[]>([]);
  const [showDebug, setShowDebug] = useState(false);
  
  // Auth State
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [documents, setDocuments] = useState<Document[]>(INITIAL_DOCUMENTS);

  const [quickReplies, setQuickReplies] = useState<QuickReply[]>(() => {
    try {
      const savedReplies = localStorage.getItem('credo_quick_replies');
      if (savedReplies) {
        return JSON.parse(savedReplies);
      }
    } catch (error) {
      console.error('Error loading quick replies:', error);
    }
    return INITIAL_QUICK_REPLIES;
  });

  const addToDebug = (msg: string) => {
    setDebugLog(prev => [...prev, `${new Date().toLocaleTimeString()}: ${msg}`]);
  };

  const showToast = (msg: string) => {
      setToastMessage(msg);
      setTimeout(() => setToastMessage(null), 3000);
  };

  // --- DATA LOADING LOGIC ---
  const loadData = async (forceRefresh = false) => {
    setIsLoadingData(true);
    setDbError(null);
    setDebugLog([]); 

    // Helper to fetch and throw specific errors
    const fetchFromCloud = async () => {
        addToDebug(`Fetching from: ${CLOUD_DB_URL}`);
        try {
            // Updated fetch with STRICT caching prevention HEADERS and MODE
            const response = await fetch(`${CLOUD_DB_URL}?t=${Date.now()}-${Math.random()}`, { 
                cache: "reload", // Forces browser to ignore local cache
                headers: {
                    'Pragma': 'no-cache',
                    'Cache-Control': 'no-cache'
                }
            });
            
            if (response.ok) {
                const data = await response.json();
                
                // Version Check Logging
                if (data.lastUpdated) {
                    const date = new Date(data.lastUpdated);
                    addToDebug(`Cloud Data Version: ${date.toLocaleString()}`);
                    setLastUpdated(data.lastUpdated);
                }

                if (data.documents && Array.isArray(data.documents)) {
                    return data;
                }
                throw new Error("Invalid JSON Structure in Cloud File");
            }
            // Throw specific errors based on status
            if (response.status === 403) throw new Error("403 Forbidden: Public Access Missing. Grant 'Storage Object Viewer' to 'allUsers'.");
            if (response.status === 404) throw new Error("404 Not Found: File 'knowledge_base_MAIN.json' missing from bucket. Did upload command succeed?");
            throw new Error(`Cloud Error: ${response.status}`);
        } catch (error: any) {
            // Check for CORS/Network error
            if (error.name === 'TypeError' && error.message.includes('Failed to fetch')) {
                throw new Error("CORS/Network Error: File missing in bucket? Check upload step.");
            }
            throw error;
        }
    };

    // 1. ADMIN MODE
    if (viewMode === 'admin') {
      addToDebug("[Admin] Checking Local Storage...");
      try {
        const savedDocs = await get('credo_documents');
        
        // If we have local data that looks real (more than just defaults), use it.
        // UNLESS forceRefresh is true, then skip local check
        if (savedDocs && Array.isArray(savedDocs) && savedDocs.length > INITIAL_DOCUMENTS.length && !forceRefresh) {
          addToDebug(`[Admin] Loaded ${savedDocs.length} docs from IndexedDB`);
          setDocuments(savedDocs);
          setDataSource('local');
        } else {
           // Local is empty, default, or force refresh requested. Try Cloud.
           addToDebug(forceRefresh ? "[Admin] Force Pull Requested." : "[Admin] Local empty/stale. Attempting Cloud fetch...");
           try {
               const data = await fetchFromCloud();
               setDocuments(data.documents);
               if (data.quickReplies) setQuickReplies(data.quickReplies);
               setDataSource('cloud');
               // Sync Cloud to Local automatically so it's editable
               await set('credo_documents', data.documents);
               addToDebug(`[Admin] Synced ${data.documents.length} docs from Cloud.`);
               showToast("Synced with Cloud Database");
           } catch (cloudErr: any) {
               console.warn("Admin Cloud fetch failed:", cloudErr);
               addToDebug(`[Admin] Cloud Fail: ${cloudErr.message}`);
               
               // Set visible error only if force refresh
               if (forceRefresh) setDbError(cloudErr.message);

               // Fallback to what we have or defaults
               if (savedDocs) setDocuments(savedDocs);
               else setDocuments(INITIAL_DOCUMENTS);
               setDataSource(savedDocs ? 'local' : 'hardcoded');
           }
        }
      } catch (err) {
        console.error("Failed to load documents from DB:", err);
        setDbError("Local Storage Error.");
        setDocuments(INITIAL_DOCUMENTS); 
      }
      setIsLoadingData(false);
    } 
    
    // 2. USER MODE: STRICT PRIORITY (Cloud Bucket -> Local -> Hardcoded)
    else if (viewMode === 'user') {
      addToDebug(`Initializing User Mode...`);

      // A. Attempt Cloud Bucket Fetch
      let cloudSuccess = false;
      try {
          const data = await fetchFromCloud();
          addToDebug(`Cloud DB Found (${data.documents.length} docs).`);
          setDocuments(data.documents);
          if (data.quickReplies) setQuickReplies(data.quickReplies);
          setDataSource('cloud');
          cloudSuccess = true;
          setIsLoadingData(false);
          return;
      } catch (err: any) {
          addToDebug(`Cloud Error: ${err.message}`);
          setDbError(err.message);
      }

      // B. Fallback to Local Storage (User's manual uploads in THIS browser)
      try {
          const localDocs = await get('credo_documents');
          if (localDocs && localDocs.length > 0) {
               addToDebug(`Found Local Data (${localDocs.length} docs).`);
               setDocuments(localDocs);
               setDataSource('local');
               if (!cloudSuccess) showToast("Cloud Unreachable. Using Local Cache.");
               setIsLoadingData(false);
               return;
          }
      } catch (e) {
           addToDebug("Local DB check failed.");
      }

      // C. Fallback to Hardcoded Constants (The "Built-in" Data)
      if (INITIAL_DOCUMENTS.length > 0) {
          addToDebug("Using Hardcoded Default Data.");
          setDocuments(INITIAL_DOCUMENTS);
          setQuickReplies(INITIAL_QUICK_REPLIES);
          setDataSource('hardcoded');
          setIsLoadingData(false);
          return;
      }

      // D. Empty State
      addToDebug("No data found anywhere.");
      setDocuments([]);
      setDataSource('empty');
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    if (viewMode !== 'landing') {
      loadData();
    }
  }, [viewMode]);

  // --- DATA PERSISTENCE ---
  useEffect(() => {
    // Save to IndexedDB (Browser Storage) ONLY if:
    // 1. Admin Mode
    // 2. User Mode AND we are using Local/Hardcoded data (allow user to edit hardcoded defaults locally)
    const shouldSave = viewMode === 'admin' || (viewMode === 'user' && (dataSource === 'local' || dataSource === 'hardcoded'));

    if (shouldSave && documents.length > 0) {
        const saveDocs = async () => {
        try {
            await set('credo_documents', documents);
        } catch (err) {
            console.error("Failed to save documents to DB:", err);
        }
        };
        const timeout = setTimeout(saveDocs, 2000);
        return () => clearTimeout(timeout);
    }
  }, [documents, viewMode, dataSource]);

  useEffect(() => {
    localStorage.setItem('credo_quick_replies', JSON.stringify(quickReplies));
  }, [quickReplies]);

  // --- MANUAL UPLOAD HANDLER ---
  const handleManualUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsLoadingData(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const json = JSON.parse(text);
        
        let newDocs: Document[] = [];
        let newReplies: QuickReply[] = [];

        if (json.documents && Array.isArray(json.documents)) {
             newDocs = json.documents;
             newReplies = Array.isArray(json.quickReplies) ? json.quickReplies : [];
        } else if (Array.isArray(json)) {
             newDocs = json;
        }

        if (newDocs.length > 0) {
            setDocuments(newDocs);
            if (newReplies.length > 0) setQuickReplies(newReplies);
            setDataSource('local');
            await set('credo_documents', newDocs);
            showToast(`Loaded ${newDocs.length} documents.`);
        } else {
            alert("Invalid Database File.");
        }
      } catch (err) {
        alert("Failed to parse file.");
      } finally {
        setIsLoadingData(false);
      }
    };
    reader.readAsText(file);
    e.target.value = ''; 
  };

  const handleAdminLogin = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (loginPassword === 'admin') {
      setIsAdminAuthenticated(true);
      setShowLoginModal(false);
      setViewMode('admin');
      setLoginPassword('');
      setLoginError('');
    } else {
      setLoginError('Incorrect password. Please try again.');
    }
  };

  const handleAdminLogout = () => {
    setIsAdminAuthenticated(false);
    setViewMode('landing');
  };

  // --- VIEW: LANDING PAGE ---
  if (viewMode === 'landing') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center p-6 relative">
        
        {/* LOGIN MODAL */}
        {showLoginModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-8 relative overflow-hidden">
              <button 
                onClick={() => { setShowLoginModal(false); setLoginPassword(''); setLoginError(''); }}
                className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              
              <div className="flex flex-col items-center mb-6">
                <div className="w-12 h-12 bg-amber-100 rounded-full flex items-center justify-center mb-3 text-amber-600">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-gray-900">Admin Access</h3>
                <p className="text-sm text-gray-500">Enter password to manage data</p>
              </div>

              <form onSubmit={handleAdminLogin}>
                <div className="mb-4">
                  <input
                    type="password"
                    value={loginPassword}
                    onChange={(e) => { setLoginPassword(e.target.value); setLoginError(''); }}
                    placeholder="Password"
                    autoFocus
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-amber-500 focus:bg-white outline-none transition-all text-sm"
                  />
                  {loginError && <p className="text-xs text-red-500 mt-2 font-medium">{loginError}</p>}
                </div>
                <button 
                  type="submit"
                  className="w-full bg-amber-500 hover:bg-amber-600 text-white font-semibold py-3 rounded-xl transition-colors shadow-lg shadow-amber-500/20"
                >
                  Login
                </button>
              </form>
              <div className="mt-4 text-center">
                 <p className="text-[10px] text-gray-400">Default password: <b>admin</b></p>
              </div>
            </div>
          </div>
        )}

        <div className="max-w-4xl w-full">
          <div className="text-center mb-12">
            <div className="w-16 h-16 bg-emerald-500 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-lg shadow-emerald-500/20">
              <span className="text-3xl font-bold text-white">C</span>
            </div>
            <h1 className="text-4xl font-bold text-white mb-3">Credo AI</h1>
            <p className="text-slate-400 text-lg">Select your interface to continue</p>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {/* User Card */}
            <button 
              onClick={() => setViewMode('user')}
              className="group relative bg-white/5 hover:bg-white/10 border border-white/10 hover:border-emerald-500/50 rounded-2xl p-8 transition-all duration-300 text-left"
            >
              <div className="absolute top-6 right-6 p-2 bg-emerald-500/10 rounded-full group-hover:bg-emerald-500/20 transition-colors">
                <ArrowRight className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="w-12 h-12 bg-blue-500/20 rounded-xl flex items-center justify-center mb-6">
                <User className="w-6 h-6 text-blue-400" />
              </div>
              <h2 className="text-2xl font-semibold text-white mb-2">User Portal</h2>
              <p className="text-slate-400 mb-6">Access the Chat Assistant to ask questions about products, prices, and services.</p>
              <span className="inline-flex items-center text-sm font-medium text-emerald-400 group-hover:text-emerald-300">
                Launch Chat <ChevronRight className="w-4 h-4 ml-1" />
              </span>
            </button>

            {/* Admin Card */}
            <button 
              onClick={() => setShowLoginModal(true)}
              className="group relative bg-white/5 hover:bg-white/10 border border-white/10 hover:border-amber-500/50 rounded-2xl p-8 transition-all duration-300 text-left"
            >
              <div className="absolute top-6 right-6 p-2 bg-amber-500/10 rounded-full group-hover:bg-amber-500/20 transition-colors">
                <ArrowRight className="w-5 h-5 text-amber-400" />
              </div>
              <div className="w-12 h-12 bg-amber-500/20 rounded-xl flex items-center justify-center mb-6">
                <Shield className="w-6 h-6 text-amber-400" />
              </div>
              <h2 className="text-2xl font-semibold text-white mb-2">Admin Portal</h2>
              <p className="text-slate-400 mb-6">Manage the Knowledge Base, upload documents, and configure system settings.</p>
              <span className="inline-flex items-center text-sm font-medium text-amber-400 group-hover:text-amber-300">
                Manage Data <ChevronRight className="w-4 h-4 ml-1" />
              </span>
            </button>
          </div>
          
          {dbError && (
             <div className="mt-8 p-4 bg-red-500/10 border border-red-500/20 rounded-lg flex items-center gap-3 text-red-400 justify-center animate-pulse">
               <AlertCircle className="w-5 h-5" />
               <p>{dbError}</p>
             </div>
          )}
        </div>
      </div>
    );
  }

  // --- VIEW: ADMIN PORTAL ---
  if (viewMode === 'admin') {
    if (!isAdminAuthenticated) {
        setViewMode('landing');
        return null;
    }

    return (
      <div className="flex h-screen bg-gray-50 text-gray-900 font-sans overflow-hidden">
        {/* Toast Notification */}
        {toastMessage && (
            <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] animate-in slide-in-from-top-4 fade-in">
                <div className="bg-gray-900/90 text-white px-6 py-3 rounded-full shadow-xl flex items-center gap-3 backdrop-blur-md">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span className="font-medium text-sm">{toastMessage}</span>
                </div>
            </div>
        )}
        
        {/* Admin Sidebar */}
        <aside className={`${isSidebarOpen ? 'w-64' : 'w-20'} bg-slate-900 text-slate-300 flex flex-col shadow-xl z-20 transition-all duration-300 ease-in-out`}>
          <div className={`p-4 border-b border-slate-800 flex items-center ${isSidebarOpen ? 'justify-between' : 'justify-center'}`}>
            {isSidebarOpen ? (
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-8 h-8 rounded-lg bg-amber-500 flex items-center justify-center text-white font-bold">A</div>
                <div className="min-w-0">
                  <h1 className="font-bold text-white tracking-tight truncate">Admin Portal</h1>
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Knowledge Base</p>
                </div>
              </div>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-amber-500 flex items-center justify-center text-white font-bold">A</div>
            )}
            <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className={`text-slate-400 hover:text-white ${!isSidebarOpen && 'hidden'}`}>
              <ChevronLeft className="w-5 h-5" />
            </button>
          </div>
          
          {!isSidebarOpen && (
             <div className="flex justify-center py-4 border-b border-slate-800">
                <button onClick={() => setIsSidebarOpen(true)} className="text-slate-400 hover:text-white"><Menu className="w-5 h-5" /></button>
             </div>
          )}

          <nav className="flex-1 p-3 space-y-2">
            <div className={`flex items-center ${isSidebarOpen ? 'gap-3 px-4' : 'justify-center px-2'} py-3 rounded-xl bg-slate-800 text-white`}>
              <Database className="w-5 h-5 shrink-0 text-amber-400" />
              {isSidebarOpen && <span className="font-medium">Documents</span>}
            </div>
          </nav>

          <div className="p-4 border-t border-slate-800">
            <button 
              onClick={handleAdminLogout}
              className={`w-full flex items-center ${isSidebarOpen ? 'gap-3 px-4' : 'justify-center px-2'} py-3 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white transition-all`}
              title="Logout"
            >
              <LogOut className="w-5 h-5 shrink-0" />
              {isSidebarOpen && <span className="font-medium">Logout</span>}
            </button>
          </div>
        </aside>

        {/* Admin Content */}
        <main className="flex-1 flex flex-col h-full overflow-hidden">
          <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-6 shadow-sm z-10 shrink-0">
            <h2 className="text-lg font-semibold text-gray-800">Data Ingestion & Management</h2>
            <div className="flex items-center gap-4">
               {dbError && (
                 <div className="flex items-center gap-1.5 text-red-600 bg-red-50 px-3 py-1.5 rounded-full border border-red-100 text-xs font-bold animate-pulse">
                   <AlertTriangle className="w-3 h-3" />
                   {dbError}
                 </div>
               )}
               {/* Last Updated Timestamp */}
               {lastUpdated && (
                   <div className="text-xs text-gray-500 font-mono hidden md:block">
                       Last Cloud Sync: {new Date(lastUpdated).toLocaleTimeString()}
                   </div>
               )}
               {dataSource === 'cloud' && <div className="text-xs text-blue-600 font-medium bg-blue-50 px-3 py-1 rounded-full border border-blue-100 flex items-center gap-1"><Cloud className="w-3 h-3"/> Synced from Cloud</div>}
               <div className="text-xs text-gray-500 font-medium bg-gray-100 px-3 py-1 rounded-full">
                 {documents.length} Files Indexed
               </div>
            </div>
          </header>
          <div className="flex-1 p-6 overflow-hidden">
            <DocumentManager 
              documents={documents} 
              setDocuments={setDocuments} 
              quickReplies={quickReplies}
              setQuickReplies={setQuickReplies}
              cloudUrl={CLOUD_DB_URL}
              onForceRefresh={() => loadData(true)}
            />
          </div>
        </main>
      </div>
    );
  }

  // --- VIEW: USER PORTAL ---
  if (viewMode === 'user') {
    return (
      <div className="flex h-screen bg-gray-50 text-gray-900 font-sans overflow-hidden">
        {/* Toast Notification */}
        {toastMessage && (
            <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] animate-in slide-in-from-top-4 fade-in">
                <div className="bg-gray-900/90 text-white px-6 py-3 rounded-full shadow-xl flex items-center gap-3 backdrop-blur-md">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span className="font-medium text-sm">{toastMessage}</span>
                </div>
            </div>
        )}

        <main className="flex-1 flex flex-col h-full max-w-6xl mx-auto w-full shadow-2xl bg-white my-0 md:my-4 md:rounded-2xl border border-gray-200 overflow-hidden relative">
          
          <header className="h-16 bg-white border-b border-gray-100 flex items-center justify-between px-6 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white font-bold shadow-sm">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900">Chat Assistant</h2>
                <div className="flex items-center gap-2">
                    <p className="text-xs font-medium flex items-center gap-1">
                    {isLoadingData ? (
                        <span className="text-gray-400">Connecting...</span> 
                    ) : (
                        <>
                            {dataSource === 'cloud' ? (
                                <span className="text-blue-600 flex items-center gap-1"><Cloud className="w-3 h-3"/> Connected to Cloud Storage</span>
                            ) : dataSource === 'local' ? (
                                <span className="text-amber-600 flex items-center gap-1"><HardDrive className="w-3 h-3"/> Using Local Draft</span>
                            ) : (
                                <span className="text-emerald-600">Online</span>
                            )}
                        </>
                    )}
                    </p>
                    {lastUpdated && (
                        <span className="text-[10px] text-gray-400 font-mono ml-2 border-l border-gray-200 pl-2">
                           Updated: {new Date(lastUpdated).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                        </span>
                    )}
                </div>
              </div>
            </div>
            
            <div className="flex items-center gap-2">
                 <button 
                    onClick={() => setShowDebug(!showDebug)}
                    className={`p-2 rounded-lg transition-all ${showDebug ? 'bg-gray-200 text-gray-800' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'}`}
                    title="Toggle Debug Log"
                 >
                    <Terminal className="w-4 h-4" />
                 </button>
                 
                 <button 
                    onClick={() => loadData(true)}
                    className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-all"
                    title="Refresh Connection"
                >
                    <RefreshCw className="w-4 h-4" />
                </button>
                 
                <button 
                onClick={() => setViewMode('landing')}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-all"
                title="Exit Chat"
                >
                <LogOut className="w-5 h-5" />
                </button>
            </div>
          </header>

          <div className="flex-1 overflow-hidden relative flex flex-col">
            
            {/* ERROR BANNER FOR CORS/NETWORK */}
            {dbError && (
              <div className="bg-red-50 text-red-600 px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 border-b border-red-100 animate-pulse">
                <AlertTriangle className="w-3 h-3" />
                {dbError}
              </div>
            )}

            {/* DEBUG PANEL */}
            {showDebug && (
                <div className="bg-slate-900 text-green-400 p-4 font-mono text-xs overflow-y-auto max-h-40 border-b border-slate-700 shadow-inner shrink-0">
                    <div className="flex justify-between items-center mb-2 border-b border-slate-800 pb-1">
                        <span className="font-bold text-white">SYSTEM LOG</span>
                        <button onClick={() => setShowDebug(false)}><X className="w-3 h-3 text-slate-500 hover:text-white"/></button>
                    </div>
                    {debugLog.length === 0 && <p className="text-slate-500 italic">No logs yet...</p>}
                    {debugLog.map((log, i) => (
                        <div key={i} className="mb-0.5">{log}</div>
                    ))}
                    {dataSource === 'cloud' && (
                        <div className="mt-2 text-blue-300 border-t border-slate-800 pt-2 font-bold">
                            Using Bucket: {CLOUD_DB_URL}
                        </div>
                    )}
                </div>
            )}

            <div className="flex-1 relative overflow-hidden">
                {isLoadingData ? (
                    <div className="flex items-center justify-center h-full flex-col gap-3">
                        <Loader2 className="w-8 h-8 text-emerald-600 animate-spin" />
                        <p className="text-sm text-gray-500">Connecting to database...</p>
                    </div>
                ) : documents.length === 0 ? (
                    // EMPTY STATE
                    <div className="flex flex-col items-center justify-center h-full p-8 text-center bg-gray-50/50">
                        <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-6 border border-gray-200">
                            <Database className="w-10 h-10 text-gray-400" />
                        </div>
                        <h3 className="text-xl font-bold text-gray-800 mb-2">Knowledge Base Empty</h3>
                        <p className="text-gray-500 max-w-md mb-8">
                            We couldn't connect to the Cloud Storage Bucket and no local data was found.
                        </p>
                        <label className="flex items-center gap-2 bg-emerald-600 text-white px-6 py-3 rounded-xl font-semibold shadow-lg shadow-emerald-600/20 hover:bg-emerald-700 transition-all cursor-pointer transform hover:scale-105 active:scale-95">
                            <UploadCloud className="w-5 h-5" />
                            Upload Database File (Local)
                            <input type="file" className="hidden" accept=".json" onChange={handleManualUpload} />
                        </label>
                    </div>
                ) : (
                    // CHAT INTERFACE
                    <ChatInterface documents={documents} quickReplies={quickReplies} />
                )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return null;
}