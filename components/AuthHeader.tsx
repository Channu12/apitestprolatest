
import React from 'react';
import { GlobalAuth } from '../types';

interface AuthHeaderProps {
  auth: GlobalAuth;
  setAuth: (a: GlobalAuth) => void;
}

const AuthHeader: React.FC<AuthHeaderProps> = ({ auth, setAuth }) => {
  return (
    <div className="px-6 py-3 border-b theme-border theme-bg-surface/30 flex items-center justify-between transition-all">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2 text-xs font-bold theme-text-secondary uppercase">
          <i className="fas fa-shield-alt"></i>
          <span>Global Auth</span>
        </div>
        <div className="relative group">
          <select 
            disabled={auth.isLocked}
            value={auth.type}
            onChange={(e) => setAuth({ ...auth, type: e.target.value as any })}
            className={`theme-bg-main border theme-border rounded px-3 py-1 text-xs focus:ring-1 focus:ring-indigo-500 cursor-pointer theme-text-primary transition-all ${auth.isLocked ? 'opacity-60 cursor-not-allowed border-indigo-500/50 ring-1 ring-indigo-500/20' : ''}`}
          >
            <option value="none">No Auth</option>
            <option value="bearer">Bearer Token</option>
            <option value="apikey">API Key</option>
            <option value="basic">Basic Auth</option>
          </select>
          {auth.isLocked && (
            <div className="absolute left-0 -top-6 hidden group-hover:block whitespace-nowrap bg-indigo-600 text-white text-[9px] px-2 py-1 rounded shadow-lg z-50">
              Locked by Swagger Spec
            </div>
          )}
        </div>

        {auth.type === 'bearer' && (
          <input 
            type="password" 
            placeholder="Bearer Token" 
            value={auth.bearerToken || ''}
            onChange={(e) => setAuth({ ...auth, bearerToken: e.target.value })}
            className="theme-bg-main border theme-border rounded px-3 py-1 text-xs w-64 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
          />
        )}
        
        {auth.type === 'apikey' && (
          <div className="flex gap-2">
             <input 
                placeholder="Key Name" 
                value={auth.apiKey || ''}
                onChange={(e) => setAuth({ ...auth, apiKey: e.target.value })}
                className="theme-bg-main border theme-border rounded px-2 py-1 text-xs w-32 font-mono" 
             />
             <input 
                placeholder="Key Value" 
                type="password" 
                value={auth.apiKeyValue || ''}
                onChange={(e) => setAuth({ ...auth, apiKeyValue: e.target.value })}
                className="theme-bg-main border theme-border rounded px-2 py-1 text-xs w-48 font-mono" 
             />
          </div>
        )}

        {auth.type === 'basic' && (
          <div className="flex gap-2">
             <input 
                placeholder="Username" 
                value={auth.username || ''}
                onChange={(e) => setAuth({ ...auth, username: e.target.value })}
                className="theme-bg-main border theme-border rounded px-2 py-1 text-xs w-32 font-mono" 
             />
             <input 
                placeholder="Password" 
                type="password" 
                value={auth.password || ''}
                onChange={(e) => setAuth({ ...auth, password: e.target.value })}
                className="theme-bg-main border theme-border rounded px-2 py-1 text-xs w-32 font-mono" 
             />
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        {auth.isLocked && (
           <span className="text-[10px] text-indigo-400 flex items-center gap-1 font-bold italic">
             <i className="fas fa-info-circle"></i>
             Strict Auth mode enabled
           </span>
        )}
        <div className="flex items-center gap-2 text-[10px] theme-text-secondary">
          <i className="fas fa-check-circle text-emerald-500/50"></i>
          <span>Persisted Settings</span>
        </div>
      </div>
    </div>
  );
};

export default AuthHeader;
