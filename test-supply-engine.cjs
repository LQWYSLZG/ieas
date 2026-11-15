// Usage: node scripts/test-supply-engine.cjs /path/to/pyodide-runtime
// Runtime version must match public/supply-engine/worker.js (0.27.7).
const fs=require('fs');const path=require('path');
(async()=>{const dir=path.resolve(process.argv[2]);const {loadPyodide}=require(path.join(dir,'pyodide.js'));const p=await loadPyodide({indexURL:dir+'/'});await p.loadPackage(['scipy','statsmodels','scikit-learn']);await p.runPythonAsync(fs.readFileSync('public/supply-engine/engine.py','utf8'));await p.runPythonAsync(fs.readFileSync('scripts/test-supply-engine.py','utf8'));})().catch(e=>{console.error(e);process.exitCode=1;});
