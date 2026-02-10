import React, { useState, useEffect } from 'react';
import { SwaggerProject, ApiEndpoint, SavedTestCase, GlobalAuth, ExecutionResult } from '../types';
import Sidebar from '../components/Sidebar';
import Workbench from '../components/Workbench';
import TestCasesPanel from '../components/TestCasesPanel';
import ReportModal from '../components/ReportModal';
import AuthHeader from '../components/AuthHeader';
import { generateManualTestCases } from '../services/geminiService';
import { runAutomatedTests } from '../services/automationService';
import * as XLSX from 'xlsx';

interface WorkspacePageProps {
  project: SwaggerProject;
  updateProject: (p: SwaggerProject) => void;
}

const WorkspacePage: React.FC<WorkspacePageProps> = ({ project, updateProject }) => {
  const [selectedEndpoint, setSelectedEndpoint] = useState<ApiEndpoint | null>(null);
  
  const [variables, setVariables] = useState<Record<string, string>>(() => {
    const saved = localStorage.getItem(`apipro_vars_${project.id}`);
    return saved ? JSON.parse(saved) : {};
  });

  const [globalAuth, setGlobalAuth] = useState<GlobalAuth>(() => {
    const saved = localStorage.getItem(`apipro_auth_${project.id}`);
    return saved ? JSON.parse(saved) : { type: 'none', isLocked: false };
  });
  
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isTestPanelCollapsed, setIsTestPanelCollapsed] = useState(false);
  const [reportData, setReportData] = useState<ExecutionResult[] | null>(null);
  const [isExecutingAutomation, setIsExecutingAutomation] = useState(false);
  const [isGeneratingMTC, setIsGeneratingMTC] = useState(false);

  useEffect(() => {
    localStorage.setItem(`apipro_vars_${project.id}`, JSON.stringify(variables));
  }, [variables, project.id]);

  useEffect(() => {
    localStorage.setItem(`apipro_auth_${project.id}`, JSON.stringify(globalAuth));
  }, [globalAuth, project.id]);

  useEffect(() => {
    if (project.endpoints.length > 0 && !selectedEndpoint) {
      setSelectedEndpoint(project.endpoints[0]);
    }
  }, [project, selectedEndpoint]);

  useEffect(() => {
    const spec = project.spec;
    const globalSecurity = spec.security || [];
    const securitySchemes = spec.components?.securitySchemes || spec.securityDefinitions || {};

    const findSchemeType = (securityReq: any) => {
      const schemeNames = Object.keys(securityReq);
      if (schemeNames.length === 0) return 'none';
      const scheme = securitySchemes[schemeNames[0]];
      if (!scheme) return 'none';

      if (scheme.type === 'http' && scheme.scheme === 'bearer') return 'bearer';
      if (scheme.type === 'apiKey') return 'apikey';
      if (scheme.type === 'http' && scheme.scheme === 'basic') return 'basic';
      if (scheme.type === 'basic') return 'basic';
      return 'none';
    };

    let targetAuthType: GlobalAuth['type'] = 'none';
    let isLocked = false;

    if (selectedEndpoint && selectedEndpoint.security && selectedEndpoint.security.length > 0) {
      targetAuthType = findSchemeType(selectedEndpoint.security[0]);
      isLocked = targetAuthType !== 'none';
    } else if (globalSecurity.length > 0) {
      targetAuthType = findSchemeType(globalSecurity[0]);
      isLocked = targetAuthType !== 'none';
    }

    if (isLocked) {
      setGlobalAuth(prev => ({ 
        ...prev, 
        type: targetAuthType, 
        isLocked: true 
      }));
    } else {
      setGlobalAuth(prev => ({ ...prev, isLocked: false }));
    }
  }, [selectedEndpoint, project.spec]);

  const handleSaveTestCase = (testCase: SavedTestCase) => {
    const updatedProject = {
      ...project,
      savedTestCases: [...project.savedTestCases, testCase]
    };
    updateProject(updatedProject);
  };

  const handleUpdateVariables = (newVars: Record<string, string>) => {
    setVariables(prev => ({ ...prev, ...newVars }));
  };

  const handleDeleteTestCases = (ids: string[]) => {
    const updatedProject = {
      ...project,
      savedTestCases: project.savedTestCases.filter(tc => !ids.includes(tc.id))
    };
    updateProject(updatedProject);
  };

  const handleRunAutomation = async (ids: string[]) => {
    if (ids.length === 0) return;
    setIsExecutingAutomation(true);
    
    try {
        const results = await runAutomatedTests(
            ids, 
            project.savedTestCases, 
            globalAuth, 
            variables,
            project.endpoints // Passed endpoints to enable AI Generation
        );
        setReportData(results);
    } catch (e) {
        console.error("Automation Error:", e);
        alert("An error occurred while running automation.");
    } finally {
        setIsExecutingAutomation(false);
    }
  };
  
  const handleGenerateMTC = async (ids: string[]) => {
      if(ids.length === 0) return;
      
      setIsGeneratingMTC(true);
      
      try {
        const allRows: any[] = [];

        // Iterate and generate (rate limited sequentially)
        for (const id of ids) {
            const tc = project.savedTestCases.find(t => t.id === id);
            if (tc) {
                const endpoint = project.endpoints.find(e => e.id === tc.endpointId);
                if (endpoint) {
                    try {
                        const mtcs = await generateManualTestCases(endpoint);
                        
                        // Map to Excel Rows
                        mtcs.forEach(m => {
                           allRows.push({
                               "Test Case ID": m.id,
                               "Module": endpoint.tags?.[0] || 'General',
                               "Title": m.description,
                               "Method": endpoint.method.toUpperCase(),
                               "Endpoint": endpoint.path,
                               "Pre-Condition": "API server is running",
                               "Input Data": typeof m.inputData === 'object' ? JSON.stringify(m.inputData) : m.inputData,
                               "Expected Result": m.expectedResult,
                               "Actual Result": "",
                               "Status": "",
                               "Type": m.type,
                               "Priority": "Medium"
                           });
                        });
                    } catch (e) {
                        console.error(`Error generating MTC for ${tc.name}`, e);
                    }
                }
            }
        }

        if (allRows.length > 0) {
            const worksheet = XLSX.utils.json_to_sheet(allRows);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Manual Test Cases");
            
            // Auto-width columns roughly
            const wscols = [
                {wch: 15}, {wch: 15}, {wch: 40}, {wch: 8}, {wch: 30}, {wch: 20}, {wch: 40}, {wch: 30}, {wch: 15}, {wch: 10}, {wch: 10}, {wch: 10}
            ];
            worksheet['!cols'] = wscols;

            XLSX.writeFile(workbook, `${project.name.replace(/\s+/g, '_')}_MTC.xlsx`);
        } else {
            alert("No Test Cases were generated. Please try again.");
        }

      } catch (error) {
        console.error("MTC Generation failed", error);
        alert("An error occurred during generation.");
      } finally {
        setIsGeneratingMTC(false);
      }
  };

  return (
    <div className="flex-1 flex overflow-hidden">
      {/* Left Panel: Explorer */}
      <div className={`${isSidebarCollapsed ? 'w-12' : 'w-72'} border-r theme-border flex flex-col transition-all theme-bg-surface/50`}>
        <div className="p-3 border-b theme-border flex items-center justify-between">
          {!isSidebarCollapsed && <span className="font-semibold text-sm">Explorer</span>}
          <button onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} className="p-1 hover:bg-white/10 rounded">
             <i className={`fas fa-${isSidebarCollapsed ? 'chevron-right' : 'chevron-left'} theme-text-secondary`}></i>
          </button>
        </div>
        {!isSidebarCollapsed && (
          <Sidebar 
            endpoints={project.endpoints} 
            selectedId={selectedEndpoint?.id || ''} 
            onSelect={setSelectedEndpoint} 
          />
        )}
      </div>

      {/* Middle Panel: Workbench */}
      <div className="flex-1 flex flex-col min-w-0 theme-bg-workbench">
        <AuthHeader auth={globalAuth} setAuth={setGlobalAuth} />
        
        <div className="flex-1 overflow-auto">
          {selectedEndpoint ? (
            <Workbench 
              endpoint={selectedEndpoint} 
              baseUrl={project.baseUrl}
              variables={variables}
              globalAuth={globalAuth}
              onVariablesChange={handleUpdateVariables}
              onSave={handleSaveTestCase} 
            />
          ) : (
            <div className="h-full flex items-center justify-center theme-text-secondary">
               <div className="text-center">
                 <i className="fas fa-rocket text-5xl mb-4 opacity-10"></i>
                 <p>Select an API endpoint to start testing</p>
               </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Panel: Shared Scenarios */}
      <div className={`${isTestPanelCollapsed ? 'w-12' : 'w-80'} border-l theme-border flex flex-col transition-all theme-bg-surface/50`}>
        <div className="p-3 border-b theme-border flex items-center justify-between">
          <button onClick={() => setIsTestPanelCollapsed(!isTestPanelCollapsed)} className="p-1 hover:bg-white/10 rounded">
             <i className={`fas fa-${isTestPanelCollapsed ? 'chevron-left' : 'chevron-right'} theme-text-secondary`}></i>
          </button>
        </div>
        {!isTestPanelCollapsed && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <TestCasesPanel 
              testCases={project.savedTestCases} 
              onDelete={handleDeleteTestCases}
              onGenerateMTC={handleGenerateMTC}
              onRunAutomation={handleRunAutomation}
              isExecuting={isExecutingAutomation}
              isGeneratingMTC={isGeneratingMTC}
              project={project}
            />
          </div>
        )}
      </div>

      {reportData && (
        <ReportModal results={reportData} onClose={() => setReportData(null)} />
      )}
    </div>
  );
};

export default WorkspacePage;