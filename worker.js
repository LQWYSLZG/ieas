/* A dedicated, disposable Python worker. Uploaded records never leave this worker. */
let runtime;
self.onmessage = async ({data}) => {
  try {
    if (!runtime) {
      postMessage({type:'progress',message:'Loading local Python engine… First use downloads the runtime; your data stays on this device.'});
      importScripts('https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js');
      runtime=await loadPyodide({indexURL:'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/'});
    }
    const packages=data.task==='forecast'?['statsmodels']:data.task==='cluster'?['scikit-learn']:['scipy'];
    postMessage({type:'progress',message:'Preparing '+packages.join(', ')+' locally…'});
    await runtime.loadPackage(packages);
    if (!runtime.globals.has('run_json')) {
      const response=await fetch(new URL('engine.py',self.location.href));
      if(!response.ok)throw Error('The analysis engine could not be loaded. Refresh and try again.');
      await runtime.runPythonAsync(await response.text());
    }
    postMessage({type:'progress',message:'Calculating and validating results… You can cancel at any time.'});
    runtime.globals.set('request_json',JSON.stringify(data));
    const result=await runtime.runPythonAsync('run_json(request_json)');
    runtime.globals.delete('request_json');
    postMessage({type:'result',result:JSON.parse(result)});
  } catch(error) {
    if(runtime)runtime.globals.delete('request_json');
    const raw=String(error.message||error);
    const lines=raw.trim().split('\n');
    postMessage({type:'error',message:lines[lines.length-1].replace(/^ValueError: /,'')});
  }
};
