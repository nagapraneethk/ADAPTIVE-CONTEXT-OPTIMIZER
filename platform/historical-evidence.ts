// The published v1.1.0 report is frozen; launch assets must not silently use altered evidence.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {importV11} from './import-v11';
export const historicalReport='benchmarks/results/v1.1.0-extended/report-extended.json';
export const historicalSha256='1b0679f94cb254b485eebd53898fdcdda57cb73eaebfba20d75052864f0f1359';
export function readHistoricalEvidence(root:string){
 const bytes=readFileSync(join(root,historicalReport));
 if(createHash('sha256').update(bytes).digest('hex')!==historicalSha256)throw new Error('Frozen v1.1 report SHA-256 mismatch; restore the published archive before generating launch assets.');
 return importV11(JSON.parse(bytes.toString('utf8')),historicalReport);
}
