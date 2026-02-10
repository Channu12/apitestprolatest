
import React, { useState } from 'react';

interface VariablesPanelProps {
  variables: Record<string, string>;
  onVariablesChange: (vars: Record<string, string>) => void;
}

const VariablesPanel: React.FC<VariablesPanelProps> = ({ variables, onVariablesChange }) => {
  const [newVarKey, setNewVarKey] = useState('');
  const [newVarValue, setNewVarValue] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVarKey.trim()) return;
    onVariablesChange({ ...variables, [newVarKey.trim()]: newVarValue });
    setNewVarKey('');
    setNewVarValue('');
  };

  const handleDelete = (key: string) => {
    const newVars = { ...variables };
    delete newVars[key];
    onVariablesChange(newVars);
  };

  const handleUpdate = (oldKey: string, newValue: string) => {
    onVariablesChange({ ...variables, [oldKey]: newValue });
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-4 border-b theme-border bg-white/5">
        <h3 className="text-xs font-bold uppercase text-slate-500 mb-3 tracking-widest">Environment Variables</h3>
        <form onSubmit={handleAdd} className="space-y-2">
          <input 
            type="text" 
            placeholder="Variable Key" 
            className="w-full theme-bg-main border theme-border rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 font-mono"
            value={newVarKey}
            onChange={(e) => setNewVarKey(e.target.value)}
          />
          <div className="flex gap-2">
            <input 
              type="text" 
              placeholder="Value" 
              className="flex-1 theme-bg-main border theme-border rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 font-mono"
              value={newVarValue}
              onChange={(e) => setNewVarValue(e.target.value)}
            />
            <button 
              type="submit"
              className="theme-accent-bg text-white px-3 rounded-lg text-xs font-bold hover:opacity-90 transition-all shadow-sm"
            >
              Add
            </button>
          </div>
        </form>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {Object.keys(variables).length === 0 ? (
          <div className="text-center py-10">
            <i className="fas fa-code theme-text-secondary opacity-20 text-3xl mb-3"></i>
            <p className="theme-text-secondary text-xs italic">No variables defined.</p>
          </div>
        ) : (
          Object.entries(variables).map(([key, value]) => (
            <div key={key} className="theme-bg-surface border theme-border rounded-lg p-3 group transition-all">
              <div className="flex justify-between items-start mb-2">
                <span className="text-[10px] font-bold text-indigo-400 font-mono">
                  {"{{" + key + "}}"}
                </span>
                <button 
                  onClick={() => handleDelete(key)}
                  className="theme-text-secondary hover:text-red-500 transition-colors"
                >
                  <i className="fas fa-trash-alt text-[10px]"></i>
                </button>
              </div>
              <div className="relative">
                <input 
                  type="text"
                  value={value}
                  onChange={(e) => handleUpdate(key, e.target.value)}
                  className="w-full bg-slate-950/50 border theme-border rounded px-2 py-1 text-xs font-mono theme-text-primary focus:ring-1 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
              <p className="text-[8px] theme-text-secondary mt-2 italic">
                Usage: Use <code className="text-indigo-400">{"{{" + key + "}}"}</code> in URLs or headers.
              </p>
            </div>
          ))
        )}
      </div>
      
      <div className="p-4 bg-indigo-500/5 border-t theme-border">
        <p className="text-[10px] theme-text-secondary leading-relaxed">
          <i className="fas fa-info-circle mr-1 text-indigo-400"></i>
          Variables are shared across all requests in this project.
        </p>
      </div>
    </div>
  );
};

export default VariablesPanel;
