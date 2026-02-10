import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  ApiEndpoint, SavedTestCase, GlobalAuth, Assertion, 
  Capture, KVItem, BodyType, RawFormat, ExecutionResult 
} from '../types';

interface WorkbenchProps {
  endpoint: ApiEndpoint;
  baseUrl: string;
  variables: Record<string, string>;
  globalAuth: GlobalAuth;
  onVariablesChange: (newVars: Record<string, string>) => void;
  onSave: (tc: SavedTestCase) => void;
}

const substituteVariables = (str: string, vars: Record<string, string>): string => {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{(.+?)\}\}/g, (_, key) => vars[key] || `{{${key}}}`);
};

const Workbench: React.FC<WorkbenchProps> = ({ endpoint, baseUrl, variables, globalAuth, onVariablesChange, onSave }) => {
  const [requestName, setRequestName] = useState(endpoint.summary || endpoint.path);
  const [method, setMethod] = useState(endpoint.method.toUpperCase());
  const [urlPath, setUrlPath] = useState(endpoint.path);
  
  const [queryParams, setQueryParams] = useState<KVItem[]>([]);
  const [headers, setHeaders] = useState<KVItem[]>([]);
  const [bodyType, setBodyType] = useState<BodyType>('none');
  const [rawFormat, setRawFormat] = useState<RawFormat>('json');
  const [bodyContent, setBodyContent] = useState('');
  const [formData, setFormData] = useState<KVItem[]>([]);
  const [urlEncoded, setUrlEncoded] = useState<KVItem[]>([]);
  
  const [assertions, setAssertions] = useState<Assertion[]>([]);
  const [captures, setCaptures] = useState<Capture[]>([]);
  
  const [activeTab, setActiveTab] = useState<'params' | 'headers' | 'body' | 'assertions' | 'captures'>('params');
  const [responseTab, setResponseTab] = useState<'body' | 'headers' | 'results' | 'captures'>('body');
  
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isResponseCollapsed, setIsResponseCollapsed] = useState(false);

  // Use a ref to track the current endpoint ID to prevent clearing results on every render
  const currentEndpointId = useRef(endpoint.id);

  const displayUrl = useMemo(() => {
    let url = `${baseUrl}${urlPath}`;
    const enabledParams = queryParams.filter(p => p.enabled && p.key);
    if (enabledParams.length > 0) {
      const qs = enabledParams
        .map(p => `${encodeURIComponent(p.key)}=${encodeURIComponent(substituteVariables(p.value, variables))}`)
        .join('&');
      url += (url.includes('?') ? '&' : '?') + qs;
    }
    return url;
  }, [baseUrl, urlPath, queryParams, variables]);

  useEffect(() => {
    // Only reset the execution result if we actually switched to a DIFFERENT endpoint
    if (currentEndpointId.current !== endpoint.id) {
      setExecutionResult(null);
      currentEndpointId.current = endpoint.id;
    }
    
    setRequestName(endpoint.summary || endpoint.path);
    setUrlPath(endpoint.path);
    setMethod(endpoint.method.toUpperCase());
    
    const params: KVItem[] = (endpoint.parameters || [])
      .filter(p => p.in === 'query')
      .map(p => {
        const schema = p.schema || {};
        const options = p.enum || p.items?.enum || schema.enum || schema.items?.enum;
        return {
          id: Math.random().toString(),
          key: p.name,
          value: p.default !== undefined ? String(p.default) : '',
          enabled: true,
          description: p.description || '',
          options: Array.isArray(options) ? options.map(String) : undefined
        };
      });
    setQueryParams(params);

    const headerItems: KVItem[] = (endpoint.parameters || [])
      .filter(p => p.in === 'header')
      .map(p => ({
        id: Math.random().toString(),
        key: p.name,
        value: p.default !== undefined ? String(p.default) : '',
        enabled: true,
        description: p.description || ''
      }));
    
    const getRawFormatFromMime = (mime: string): RawFormat => {
      if (mime.includes('json')) return 'json';
      if (mime.includes('xml')) return 'xml';
      if (mime.includes('javascript')) return 'javascript';
      if (mime.includes('html')) return 'html';
      return 'text';
    };

    const generateMockFromSchema = (schema: any): string => {
      if (!schema) return '';
      if (schema.example) return JSON.stringify(schema.example, null, 2);
      if (schema.type === 'object' && schema.properties) {
        const mock: any = {};
        Object.keys(schema.properties).forEach(key => {
          const prop = schema.properties[key];
          if (prop.example !== undefined) mock[key] = prop.example;
          else if (prop.default !== undefined) mock[key] = prop.default;
          else {
            switch (prop.type) {
              case 'string': mock[key] = prop.format === 'date-time' ? new Date().toISOString() : "string"; break;
              case 'integer':
              case 'number': mock[key] = 0; break;
              case 'boolean': mock[key] = true; break;
              case 'array': mock[key] = []; break;
              case 'object': mock[key] = {}; break;
              default: mock[key] = null;
            }
          }
        });
        return JSON.stringify(mock, null, 2);
      }
      return '';
    };

    const schemaToKV = (schema: any): KVItem[] => {
      if (!schema || !schema.properties) return [];
      return Object.keys(schema.properties).map(key => ({
        id: Math.random().toString(),
        key,
        value: schema.properties[key].default !== undefined ? String(schema.properties[key].default) : (schema.properties[key].example !== undefined ? String(schema.properties[key].example) : ''),
        enabled: true,
        type: schema.properties[key].format === 'binary' || schema.properties[key].type === 'file' ? 'file' : 'text',
        description: schema.properties[key].description || ''
      }));
    };

    let initialBody = '';
    let detectedBodyType: BodyType = 'none';
    let detectedRawFormat: RawFormat = 'json';
    let detectedFormData: KVItem[] = [];
    let detectedUrlEncoded: KVItem[] = [];

    if (endpoint.requestBody) {
      const content = endpoint.requestBody.content || {};
      const mimeTypes = Object.keys(content);
      if (mimeTypes.length > 0) {
        if (content['application/json']) {
          detectedBodyType = 'raw';
          detectedRawFormat = 'json';
          const media = content['application/json'];
          initialBody = media.example ? (typeof media.example === 'object' ? JSON.stringify(media.example, null, 2) : String(media.example)) : generateMockFromSchema(media.schema);
        } else if (content['multipart/form-data']) {
          detectedBodyType = 'form-data';
          detectedFormData = schemaToKV(content['multipart/form-data'].schema);
        } else if (content['application/x-www-form-urlencoded']) {
          detectedBodyType = 'x-www-form-urlencoded';
          detectedUrlEncoded = schemaToKV(content['application/x-www-form-urlencoded'].schema);
        } else if (content['application/octet-stream']) {
          detectedBodyType = 'binary';
        } else {
          const mime = mimeTypes[0];
          detectedBodyType = 'raw';
          detectedRawFormat = getRawFormatFromMime(mime);
          const media = content[mime];
          initialBody = media.example ? (typeof media.example === 'object' ? JSON.stringify(media.example, null, 2) : String(media.example)) : generateMockFromSchema(media.schema);
        }
      }
    } else {
      const bodyParam = endpoint.parameters?.find(p => p.in === 'body');
      const formDataParams = endpoint.parameters?.filter(p => p.in === 'formData');
      if (bodyParam) {
        detectedBodyType = 'raw';
        detectedRawFormat = 'json';
        initialBody = bodyParam.example ? (typeof bodyParam.example === 'object' ? JSON.stringify(bodyParam.example, null, 2) : String(bodyParam.example)) : generateMockFromSchema(bodyParam.schema);
      } else if (formDataParams && formDataParams.length > 0) {
        const consumes = (endpoint as any).consumes || [];
        const isUrlEncoded = consumes.includes('application/x-www-form-urlencoded');
        detectedBodyType = isUrlEncoded ? 'x-www-form-urlencoded' : 'form-data';
        const kvs = formDataParams.map(p => ({
          id: Math.random().toString(),
          key: p.name,
          value: p.default !== undefined ? String(p.default) : (p.example !== undefined ? String(p.example) : ''),
          enabled: true,
          type: (p.type === 'file' ? 'file' : 'text') as 'text' | 'file',
          description: p.description || ''
        }));
        if (isUrlEncoded) detectedUrlEncoded = kvs; else detectedFormData = kvs;
      }
    }

    const contentTypeVal = detectedBodyType === 'raw' ? `application/${detectedRawFormat}` : (detectedBodyType === 'form-data' ? 'multipart/form-data' : (detectedBodyType === 'x-www-form-urlencoded' ? 'application/x-www-form-urlencoded' : null));
    if (contentTypeVal && !headerItems.some(h => h.key.toLowerCase() === 'content-type')) {
       headerItems.push({ id: 'ct-auto', key: 'Content-Type', value: contentTypeVal, enabled: true, description: 'Auto-detected' });
    }

    setHeaders(headerItems);
    setBodyType(detectedBodyType);
    setRawFormat(detectedRawFormat);
    setBodyContent(initialBody);
    setFormData(detectedFormData);
    setUrlEncoded(detectedUrlEncoded);
  }, [endpoint.id, baseUrl]); // Dependency changed to ID to be stable

  const evaluateAssertions = (res: any, assertions: Assertion[]): any[] => {
    return assertions.map(a => {
      let actualValue: any = '';
      let passed = false;
      switch(a.type) {
        case 'status_code': actualValue = res.statusCode.toString(); break;
        case 'response_time': actualValue = res.responseTime.toString(); break;
        case 'body': actualValue = typeof res.response.body === 'string' ? res.response.body : JSON.stringify(res.response.body); break;
        case 'json_path':
          if (a.property && res.response.body) {
             const pathParts = a.property.replace('$.', '').split('.');
             let target = res.response.body;
             for (const part of pathParts) {
               if (target && typeof target === 'object') target = target[part];
               else break;
             }
             actualValue = target?.toString() || 'not found';
          }
          break;
        case 'header_value': actualValue = a.property ? res.response.headers[a.property] || 'not found' : 'no header'; break;
        default: actualValue = 'unknown';
      }
      const expected = a.expected;
      switch(a.operator) {
        case 'eq': passed = actualValue === expected; break;
        case 'neq': passed = actualValue !== expected; break;
        case 'gt': passed = Number(actualValue) > Number(expected); break;
        case 'lt': passed = Number(actualValue) < Number(expected); break;
        case 'contains': passed = String(actualValue).includes(expected); break;
        case 'exists': passed = actualValue !== 'not found' && actualValue !== undefined; break;
        default: passed = false;
      }
      return { assertion: a, passed, actual: actualValue };
    });
  };

  const handleExecute = async () => {
    setIsExecuting(true);
    setExecutionResult(null);
    setIsResponseCollapsed(false);
    
    const startTime = performance.now();
    try {
      const fetchHeaders = new Headers();
      
      headers.filter(h => h.enabled && h.key).forEach(h => {
        fetchHeaders.append(h.key, substituteVariables(h.value, variables));
      });

      if (globalAuth.type === 'bearer' && globalAuth.bearerToken) {
        fetchHeaders.append('Authorization', `Bearer ${globalAuth.bearerToken}`);
      } else if (globalAuth.type === 'apikey' && globalAuth.apiKey && globalAuth.apiKeyValue) {
        fetchHeaders.append(globalAuth.apiKey, globalAuth.apiKeyValue);
      } else if (globalAuth.type === 'basic' && globalAuth.username && globalAuth.password) {
        const credentials = btoa(`${globalAuth.username}:${globalAuth.password}`);
        fetchHeaders.append('Authorization', `Basic ${credentials}`);
      }

      const options: RequestInit = {
        method,
        headers: fetchHeaders,
      };

      if (method !== 'GET' && method !== 'HEAD') {
        if (bodyType === 'raw') {
          options.body = substituteVariables(bodyContent, variables);
        } else if (bodyType === 'x-www-form-urlencoded') {
          const params = new URLSearchParams();
          urlEncoded.filter(i => i.enabled && i.key).forEach(i => {
            params.append(i.key, substituteVariables(i.value, variables));
          });
          options.body = params;
        } else if (bodyType === 'form-data') {
          const fd = new FormData();
          formData.filter(i => i.enabled && i.key).forEach(i => {
            fd.append(i.key, substituteVariables(i.value, variables));
          });
          options.body = fd;
        }
      }

      const response = await fetch(displayUrl, options);
      const endTime = performance.now();
      
      let responseBody: any;
      const contentType = response.headers.get('content-type') || '';
      try {
        if (contentType.includes('application/json')) {
          responseBody = await response.json();
        } else {
          responseBody = await response.text();
        }
      } catch (e) {
        responseBody = "[Error parsing response body]";
      }

      const resHeaders: Record<string, string> = {};
      response.headers.forEach((v, k) => { resHeaders[k] = v; });

      const realResult: ExecutionResult = {
        id: Math.random().toString(),
        testCaseId: 'manual',
        testCaseName: requestName,
        status: 'pass',
        statusCode: response.status,
        statusText: response.statusText,
        responseTime: Math.round(endTime - startTime),
        request: {
          method,
          url: displayUrl,
          headers: Object.fromEntries(fetchHeaders.entries()),
          body: bodyType === 'raw' ? options.body : (options.body instanceof FormData ? "[FormData Content]" : options.body?.toString())
        },
        response: {
          headers: resHeaders,
          body: responseBody
        },
        assertionResults: [],
        capturedData: [],
        timestamp: Date.now()
      };
      
      realResult.assertionResults = evaluateAssertions(realResult, assertions);
      const allPassed = realResult.assertionResults.every(r => r.passed);
      realResult.status = (allPassed && response.ok) ? 'pass' : 'fail';
      
      setExecutionResult(realResult);
    } catch (err: any) {
      const endTime = performance.now();
      const errorResult: ExecutionResult = {
        id: Math.random().toString(),
        testCaseId: 'manual',
        testCaseName: requestName,
        status: 'error',
        statusCode: 0,
        statusText: 'CORS or Network Error',
        responseTime: Math.round(endTime - startTime),
        request: { method, url: displayUrl, headers: {}, body: bodyContent },
        response: { 
          headers: {}, 
          body: { 
            error: err.message, 
            troubleshooting: [
              "1. Is the API server reachable?",
              "2. MIXED CONTENT: If this app is on HTTPS and the API is HTTP (like 49.249.29.6), browsers block it automatically.",
              "3. CORS: The server must send 'Access-Control-Allow-Origin'. Numeric IPs often lack proper CORS headers.",
              "4. Try using a 'CORS Unblock' extension for development purposes."
            ] 
          } 
        },
        assertionResults: [],
        capturedData: [],
        timestamp: Date.now()
      };
      setExecutionResult(errorResult);
    } finally {
      setIsExecuting(false);
      setResponseTab('body');
    }
  };

  const handleSave = () => {
    onSave({
      id: Math.random().toString(),
      name: requestName,
      endpointId: endpoint.id,
      method,
      url: displayUrl,
      queryParams,
      headers,
      bodyType,
      rawFormat,
      body: bodyContent,
      formData,
      urlEncoded,
      assertions,
      captures,
      auth: globalAuth,
      createdAt: Date.now()
    });
  };

  return (
    <div className="flex flex-col h-full overflow-hidden relative">
      {/* URL BAR */}
      <div className="p-4 border-b theme-border flex gap-2 theme-bg-surface/30 items-center shrink-0">
        <div className={`px-4 py-1.5 text-white font-black rounded-lg text-xs uppercase shadow-sm ${method === 'GET' ? 'bg-emerald-600' : method === 'POST' ? 'bg-indigo-600' : 'bg-amber-600'}`}>
          {method}
        </div>
        <div className="flex-1 theme-bg-main border theme-border rounded-lg flex overflow-hidden">
          <input 
            type="text"
            value={displayUrl}
            readOnly
            className="flex-1 bg-transparent px-4 py-2 text-xs font-mono theme-text-primary outline-none cursor-default opacity-80"
          />
        </div>
        <button onClick={handleExecute} disabled={isExecuting} className="theme-accent-bg text-white px-8 py-2 rounded-lg font-bold text-xs hover:opacity-90 disabled:opacity-50 shadow-xl transition-all active:scale-95">
          {isExecuting ? 'Sending...' : 'Send'}
        </button>
        <button onClick={handleSave} className="theme-bg-surface border theme-border theme-text-primary px-5 py-2 rounded-lg text-xs font-bold hover:bg-white/5 transition-all">
          Save
        </button>
      </div>

      <div className={`flex flex-col overflow-hidden transition-all duration-300 ${isResponseCollapsed ? 'flex-1' : 'h-1/2'}`}>
        {/* Tabs */}
        <div className="flex px-4 border-b theme-border bg-white/5 overflow-x-auto shrink-0">
          {(['params', 'headers', 'body', 'assertions', 'captures'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-6 py-3.5 text-[10px] font-black uppercase tracking-widest transition-all border-b-2 whitespace-nowrap ${activeTab === tab ? 'border-indigo-500 theme-accent-text theme-bg-surface' : 'border-transparent theme-text-secondary hover:theme-text-primary'}`}
            >
              {tab}
              {tab === 'body' && bodyType !== 'none' && <span className="ml-2 w-2 h-2 rounded-full bg-indigo-500 inline-block"></span>}
            </button>
          ))}
        </div>

        {/* Request Content */}
        <div className="flex-1 overflow-auto p-6">
          {activeTab === 'params' && (
            <div className="space-y-6">
              <h4 className="text-[11px] font-black theme-text-secondary uppercase tracking-[0.2em]">Query Parameters</h4>
              <KVEditor items={queryParams} onUpdate={setQueryParams} />
            </div>
          )}

          {activeTab === 'headers' && (
            <div className="space-y-6">
              <h4 className="text-[11px] font-black theme-text-secondary uppercase tracking-[0.2em]">Request Headers</h4>
              <KVEditor items={headers} onUpdate={setHeaders} />
            </div>
          )}

          {activeTab === 'body' && (
            <div className="h-full flex flex-col space-y-6">
              <div className="flex gap-6 text-[10px] font-black theme-text-secondary items-center flex-wrap">
                {(['none', 'raw', 'form-data', 'x-www-form-urlencoded', 'binary'] as BodyType[]).map(bt => (
                  <label key={bt} className="flex items-center gap-2 cursor-pointer hover:theme-accent-text transition-colors group">
                    <input type="radio" checked={bodyType === bt} onChange={() => setBodyType(bt)} className="accent-indigo-500 w-4 h-4 rounded" />
                    <span className="uppercase tracking-widest group-hover:underline underline-offset-4">{bt.replace('-', ' ')}</span>
                  </label>
                ))}
              </div>

              {bodyType === 'raw' && (
                <div className="flex-1 flex flex-col space-y-3">
                  <div className="flex items-center gap-3">
                    <select 
                      value={rawFormat} 
                      onChange={(e) => setRawFormat(e.target.value as RawFormat)}
                      className="theme-bg-main border theme-border rounded-lg px-3 py-1.5 text-[10px] font-black uppercase theme-text-primary outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {['json', 'xml', 'text', 'javascript', 'html'].map(f => <option key={f} value={f}>{f}</option>)}
                    </select>
                    <span className="text-[10px] theme-text-secondary italic font-medium">Variables supported via {"{{key}}"}</span>
                  </div>
                  <textarea 
                    className="flex-1 w-full theme-bg-main border theme-border rounded-xl p-5 font-mono text-sm leading-relaxed focus:ring-2 focus:outline-none focus:ring-indigo-500/50 resize-none theme-text-primary shadow-inner min-h-[150px]"
                    value={bodyContent}
                    onChange={(e) => setBodyContent(e.target.value)}
                    placeholder='{"key": "value"}'
                  />
                </div>
              )}
              {bodyType === 'form-data' && <KVEditor items={formData} onUpdate={setFormData} showType />}
              {bodyType === 'x-www-form-urlencoded' && <KVEditor items={urlEncoded} onUpdate={setUrlEncoded} />}
              {bodyType === 'binary' && <div className="py-24 text-center border-2 border-dashed theme-border rounded-2xl bg-white/5 flex flex-col items-center gap-4">
                <i className="fas fa-file-upload text-4xl theme-text-secondary opacity-30"></i>
                <p className="text-sm font-bold theme-text-secondary">Binary uploads are handled via file pickers.</p>
                <button className="theme-accent-bg text-white px-6 py-2 rounded-lg text-xs font-bold shadow-lg">Select Binary File</button>
              </div>}
              {bodyType === 'none' && <div className="py-24 text-center theme-text-secondary text-sm italic font-medium opacity-50">This request does not include a body.</div>}
            </div>
          )}

          {activeTab === 'assertions' && (
            <div className="space-y-6">
               <div className="flex justify-between items-center">
                 <h4 className="text-[11px] font-black theme-text-secondary uppercase tracking-[0.2em]">Validation Rules</h4>
                 <button onClick={() => setAssertions([...assertions, { id: Math.random().toString(), type: 'status_code', operator: 'eq', expected: '200' }])} className="text-[10px] theme-accent-text hover:underline font-black tracking-widest">+ ADD NEW ASSERTION</button>
               </div>
               <div className="space-y-3">
                 {assertions.map(a => (
                   <div key={a.id} className="flex gap-3 items-center theme-bg-surface p-3 rounded-xl border theme-border shadow-sm group">
                     <select value={a.type} onChange={(e) => setAssertions(assertions.map(item => item.id === a.id ? { ...item, type: e.target.value as any } : item))} className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 w-36 outline-none">
                       <option value="status_code">Status Code</option>
                       <option value="response_time">Response Time</option>
                       <option value="json_path">JSON Path</option>
                       <option value="body">Response Body</option>
                       <option value="header_value">Header Value</option>
                     </select>
                     {a.type === 'json_path' || a.type === 'header_value' ? (
                        <input value={a.property || ''} onChange={(e) => setAssertions(assertions.map(item => item.id === a.id ? { ...item, property: e.target.value } : item))} placeholder={a.type === 'json_path' ? "$.path" : "Header Name"} className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 flex-1 outline-none" />
                     ) : null}
                     <select value={a.operator} onChange={(e) => setAssertions(assertions.map(item => item.id === a.id ? { ...item, operator: e.target.value as any } : item))} className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 w-24 outline-none">
                       <option value="eq">==</option>
                       <option value="neq">!=</option>
                       <option value="contains">contains</option>
                       <option value="gt">&gt;</option>
                       <option value="lt">&lt;</option>
                       <option value="exists">exists</option>
                     </select>
                     <input value={a.expected} onChange={(e) => setAssertions(assertions.map(item => item.id === a.id ? { ...item, expected: e.target.value } : item))} placeholder="Expected value..." className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 flex-1 outline-none" />
                     <button onClick={() => setAssertions(assertions.filter(item => item.id !== a.id))} className="text-rose-500 hover:text-rose-400 p-2 opacity-50 group-hover:opacity-100 transition-opacity"><i className="fas fa-trash-alt text-[11px]"></i></button>
                   </div>
                 ))}
               </div>
            </div>
          )}
          
          {activeTab === 'captures' && (
            <div className="space-y-6">
               <div className="flex justify-between items-center">
                 <h4 className="text-[11px] font-black theme-text-secondary uppercase tracking-[0.2em]">Variable Extractions</h4>
                 <button onClick={() => setCaptures([...captures, { id: Math.random().toString(), type: 'json_path', variableName: '' }])} className="text-[10px] theme-accent-text hover:underline font-black tracking-widest">+ NEW CAPTURE RULE</button>
               </div>
               {captures.map(c => (
                 <div key={c.id} className="flex gap-4 items-center theme-bg-surface p-4 rounded-xl border theme-border shadow-sm group">
                    <select value={c.type} onChange={(e) => setCaptures(captures.map(item => item.id === c.id ? { ...item, type: e.target.value as any } : item))} className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 w-36 outline-none">
                      <option value="json_path">JSON Path</option>
                      <option value="header_value">Header</option>
                      <option value="status_code">Status Code</option>
                    </select>
                    <input value={c.property || ''} onChange={(e) => setCaptures(captures.map(item => item.id === c.id ? { ...item, property: e.target.value } : item))} placeholder="e.g. $.id" className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 flex-1 outline-none" />
                    <span className="text-[10px] font-black theme-text-secondary uppercase">Save As</span>
                    <input value={c.variableName} onChange={(e) => setCaptures(captures.map(item => item.id === c.id ? { ...item, variableName: e.target.value } : item))} placeholder="variable_name" className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 flex-1 outline-none" />
                    <button onClick={() => setCaptures(captures.filter(item => item.id !== c.id))} className="text-rose-500 p-2 opacity-50 group-hover:opacity-100 transition-opacity"><i className="fas fa-trash-alt text-[11px]"></i></button>
                 </div>
               ))}
            </div>
          )}
        </div>
      </div>

      {/* Response Panel - Permanently visible bottom section */}
      <div className={`transition-all duration-300 border-t theme-border flex flex-col theme-bg-surface shadow-[0_-8px_30px_rgba(0,0,0,0.15)] z-20 overflow-hidden ${isResponseCollapsed ? 'h-10' : 'flex-1 min-h-[250px]'}`}>
          {/* Header Bar */}
          <div className="flex items-center justify-between px-6 py-2 bg-white/5 border-b theme-border shrink-0">
            <div className="flex items-center gap-6">
              <button 
                onClick={() => setIsResponseCollapsed(!isResponseCollapsed)}
                className="p-1.5 hover:bg-white/10 rounded-md theme-text-secondary transition-all"
                title={isResponseCollapsed ? "Expand Response" : "Collapse Response"}
              >
                <i className={`fas fa-chevron-${isResponseCollapsed ? 'up' : 'down'} text-[10px]`}></i>
              </button>
              <h4 className="text-[10px] font-black theme-text-secondary uppercase tracking-[0.2em]">Response</h4>
              
              {!isResponseCollapsed && executionResult && (
                <div className="flex gap-4 border-l theme-border pl-6 ml-2">
                  {(['body', 'headers', 'results'] as const).map(t => (
                    <button 
                      key={t}
                      onClick={() => setResponseTab(t)}
                      className={`text-[9px] font-black uppercase tracking-[0.2em] py-1 transition-all ${responseTab === t ? 'theme-accent-text border-b border-indigo-500' : 'theme-text-secondary hover:theme-text-primary'}`}
                    >
                      {t} {t === 'results' && executionResult.assertionResults.length > 0 && <span className="ml-1 text-[8px] theme-bg-main px-1.5 py-0.5 rounded-full border theme-border">{executionResult.assertionResults.length}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {executionResult && !isResponseCollapsed && (
              <div className="flex gap-6 text-[10px] font-black items-center">
                <div className={`flex items-center gap-2 px-3 py-1 rounded-lg ${executionResult.statusCode >= 200 && executionResult.statusCode < 400 ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-500 border border-rose-500/20'}`}>
                  <span className={`w-2 h-2 rounded-full ${executionResult.statusCode >= 200 && executionResult.statusCode < 400 ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
                  {executionResult.statusCode || 'ERROR'} {executionResult.statusText}
                </div>
                <div className="theme-text-secondary flex items-center gap-2 opacity-80">
                  <i className="far fa-clock"></i>
                  {executionResult.responseTime}ms
                </div>
              </div>
            )}
          </div>

          {/* Content Area */}
          <div className="flex-1 overflow-hidden flex flex-col bg-black/10">
            {!isResponseCollapsed && (
              <>
                {isExecuting ? (
                  <div className="h-full flex flex-col items-center justify-center gap-4">
                    <div className="w-10 h-10 border-4 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin"></div>
                    <p className="text-xs font-black uppercase tracking-widest theme-text-secondary animate-pulse">Request in progress...</p>
                  </div>
                ) : executionResult ? (
                  <div className="flex-1 flex flex-col overflow-hidden p-6">
                    {responseTab === 'body' && (
                      <div className="flex-1 flex flex-col min-h-0">
                        <div className="flex justify-between items-center mb-3 px-1 shrink-0">
                          <span className="text-[10px] theme-text-secondary font-black uppercase tracking-widest opacity-60">Format: {executionResult.response.headers['content-type']?.includes('json') ? 'JSON' : 'RAW'}</span>
                          <span className="text-[10px] theme-text-secondary italic font-medium opacity-60">Received at {new Date(executionResult.timestamp).toLocaleTimeString()}</span>
                        </div>
                        {executionResult.status === 'error' && (
                          <div className="mb-4 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs shrink-0">
                            <p className="font-black mb-2 uppercase tracking-widest flex items-center gap-2">
                              <i className="fas fa-exclamation-triangle"></i> Execution Failed
                            </p>
                            <ul className="list-disc ml-5 space-y-1 opacity-80">
                              {executionResult.response.body.troubleshooting?.map((item: string, i: number) => <li key={i}>{item}</li>)}
                            </ul>
                          </div>
                        )}
                        <div className="flex-1 min-h-0 bg-slate-950/40 rounded-xl overflow-hidden border theme-border flex flex-col shadow-inner">
                          <pre className="flex-1 p-5 text-xs font-mono theme-text-primary leading-relaxed overflow-auto scroll-smooth custom-scrollbar">
                            {typeof executionResult.response.body === 'object' ? JSON.stringify(executionResult.response.body, null, 2) : executionResult.response.body}
                          </pre>
                        </div>
                      </div>
                    )}

                    {responseTab === 'headers' && (
                      <div className="flex-1 overflow-auto space-y-4 max-w-4xl">
                        <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-[10px] theme-text-secondary flex items-start gap-3">
                          <i className="fas fa-info-circle mt-0.5 text-amber-500"></i>
                          <p>Browsers restrict access to most response headers unless the server explicitly exposes them via <b>Access-Control-Expose-Headers</b>.</p>
                        </div>
                        <div className="space-y-2">
                          {Object.keys(executionResult.response.headers).length === 0 ? (
                            <div className="py-10 text-center text-xs theme-text-secondary opacity-50 italic">No accessible headers found.</div>
                          ) : (
                            Object.entries(executionResult.response.headers).map(([k, v]) => (
                              <div key={k} className="flex gap-6 text-[11px] py-2 border-b border-white/5 last:border-none group">
                                <span className="w-48 font-black theme-text-secondary uppercase tracking-tighter shrink-0 group-hover:theme-accent-text transition-colors">{k}</span>
                                <span className="theme-text-primary font-mono break-all opacity-90">{String(v)}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    {responseTab === 'results' && (
                      <div className="flex-1 overflow-auto space-y-4 max-w-4xl">
                        {executionResult.assertionResults.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-20 opacity-30">
                            <i className="fas fa-tasks text-4xl mb-4"></i>
                            <p className="text-xs font-black uppercase tracking-widest">No Assertions Configured</p>
                          </div>
                        ) : (
                          executionResult.assertionResults.map((r, i) => (
                            <div key={i} className={`p-5 rounded-2xl border flex items-center justify-between gap-6 transition-all ${r.passed ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-rose-500/5 border-rose-500/20 shadow-lg'}`}>
                               <div className="flex items-center gap-5">
                                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm shadow-sm ${r.passed ? 'bg-emerald-500/20 text-emerald-500' : 'bg-rose-500/20 text-rose-500'}`}>
                                    <i className={`fas fa-${r.passed ? 'check' : 'times'}`}></i>
                                  </div>
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-black theme-text-primary uppercase tracking-widest">
                                      {r.assertion.type.replace('_', ' ')}
                                    </span>
                                    <span className="text-xs theme-text-secondary font-medium">
                                      Expected {r.assertion.operator} <b className="theme-text-primary">{r.assertion.expected}</b> {r.assertion.property && <>for <span className="font-mono text-[10px] theme-bg-main px-1.5 py-0.5 rounded border theme-border">{r.assertion.property}</span></>}
                                    </span>
                                  </div>
                               </div>
                               <div className="text-right flex flex-col gap-1">
                                  <span className={`text-[10px] font-black tracking-widest block ${r.passed ? 'text-emerald-500' : 'text-rose-500'}`}>
                                    {r.passed ? 'SUCCESS' : 'FAILURE'}
                                  </span>
                                  <span className="text-xs theme-text-secondary font-mono bg-black/20 px-3 py-1 rounded-lg">
                                    Actual: {r.actual}
                                  </span>
                               </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center p-10 opacity-30 grayscale hover:grayscale-0 hover:opacity-100 transition-all duration-700">
                    <div className="w-16 h-16 theme-bg-main border-2 theme-border rounded-2xl flex items-center justify-center mb-6 shadow-2xl rotate-3 hover:rotate-0 transition-transform">
                      <i className="fas fa-paper-plane text-2xl theme-accent-text"></i>
                    </div>
                    <h5 className="text-[10px] font-black uppercase tracking-[0.3em] mb-2">Endpoint Ready</h5>
                    <p className="text-[10px] theme-text-secondary max-w-xs font-medium italic">Click <span className="theme-accent-text font-bold uppercase">Send</span> to view response data.</p>
                  </div>
                )}
              </>
            )}
          </div>
      </div>
    </div>
  );
};

interface KVEditorProps {
  items: KVItem[];
  onUpdate: (items: KVItem[]) => void;
  showType?: boolean;
}

const KVEditor: React.FC<KVEditorProps> = ({ items, onUpdate, showType }) => {
  const addRow = () => onUpdate([...items, { id: Math.random().toString(), key: '', value: '', enabled: true, type: 'text' }]);
  const updateRow = (id: string, field: keyof KVItem, val: any) => onUpdate(items.map(item => item.id === id ? { ...item, [field]: val } : item));
  const removeRow = (id: string) => onUpdate(items.filter(item => item.id !== id));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[40px_1fr_1fr_40px] gap-4 text-[10px] font-black theme-text-secondary px-3 uppercase tracking-[0.2em] opacity-60">
        <span></span>
        <span>Key</span>
        <span>Value</span>
        <span></span>
      </div>
      <div className="space-y-2">
        {items.map(item => (
          <div key={item.id} className="grid grid-cols-[40px_1fr_1fr_40px] gap-4 items-center group theme-bg-surface/30 p-1.5 rounded-xl border border-transparent hover:border-indigo-500/30 transition-all">
            <div className="flex justify-center">
              <input type="checkbox" checked={item.enabled} onChange={(e) => updateRow(item.id, 'enabled', e.target.checked)} className="accent-indigo-500 w-4 h-4 rounded" />
            </div>
            <input 
              className="theme-bg-main border theme-border rounded-lg px-4 py-2 text-xs font-mono theme-text-primary focus:ring-2 focus:ring-indigo-500/50 outline-none transition-all" 
              placeholder="key" 
              value={item.key} 
              onChange={(e) => updateRow(item.id, 'key', e.target.value)}
            />
            <div className="flex gap-2 items-center">
              {showType && (
                <select value={item.type} onChange={(e) => updateRow(item.id, 'type', e.target.value)} className="theme-bg-main border theme-border rounded-lg text-[10px] font-bold p-2 theme-text-primary outline-none shrink-0">
                  <option value="text">TEXT</option>
                  <option value="file">FILE</option>
                </select>
              )}
              {item.options ? (
                <select 
                  className="flex-1 theme-bg-main border theme-border rounded-lg px-4 py-2 text-xs font-mono theme-text-primary focus:ring-2 focus:ring-indigo-500/50 outline-none"
                  value={item.value}
                  onChange={(e) => updateRow(item.id, 'value', e.target.value)}
                >
                  <option value="">-- select --</option>
                  {item.options.map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              ) : (
                <input 
                  className="flex-1 theme-bg-main border theme-border rounded-lg px-4 py-2 text-xs font-mono theme-text-primary focus:ring-2 focus:ring-indigo-500/50 outline-none transition-all" 
                  placeholder="value" 
                  value={item.value} 
                  onChange={(e) => updateRow(item.id, 'value', e.target.value)}
                />
              )}
            </div>
            <div className="flex justify-center">
              <button onClick={() => removeRow(item.id)} className="text-rose-500 opacity-20 group-hover:opacity-100 transition-opacity hover:scale-110 active:scale-90"><i className="fas fa-trash-alt text-[11px]"></i></button>
            </div>
          </div>
        ))}
      </div>
      <button onClick={addRow} className="theme-accent-text text-[10px] font-black uppercase hover:underline tracking-widest px-3 py-1 rounded-lg hover:bg-indigo-500/10 transition-all">+ Add Entry</button>
    </div>
  );
};

export default Workbench;