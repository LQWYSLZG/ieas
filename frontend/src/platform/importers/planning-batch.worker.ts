import { readPlanningFiles } from './planning-batch';
self.onmessage = ({ data }: MessageEvent<Parameters<typeof readPlanningFiles>[0]>) => {
  try { self.postMessage({ result: readPlanningFiles(data) }); }
  catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'The files could not be read.' }); }
};
