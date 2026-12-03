import {createWorkerRunner} from '../worker-runner.js';
import {workerLimit} from '../parallelism.js';
export const desktopJob=createWorkerRunner(new URL('./worker.js',import.meta.url),workerLimit);
