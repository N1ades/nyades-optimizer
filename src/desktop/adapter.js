import {createWorkerRunner} from '../worker-runner.js';
export const desktopJob=createWorkerRunner(new URL('./worker.js',import.meta.url),2);
