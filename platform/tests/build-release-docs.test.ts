import {test,expect} from 'bun:test';
import {mkdtempSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildReleaseDocs,insertVerifiedEvidence} from '../build-release-docs';
test('reviewed docs expose both controls while preserving the historical section',()=>{
 const s:any={vsA:{tokens:70,cost:65,wall:50},vsD:{tokens:20,cost:25,wall:10},totals:{A:{checksPassed:100},C:{checksPassed:100},D:{checksPassed:100}}};
 const historical='<h2 id="evidence">Published v1.1.0 results</h2><p>Historical limitations</p>';
 const page=insertVerifiedEvidence(historical,s);for(const term of ['70.00%','25.00%','300 independent checks','Historical limitations','benchmark-long.html'])expect(page).toContain(term);
 expect(()=>insertVerifiedEvidence('missing',s)).toThrow('unique historical');
});
test('verified documentation refuses a missing archive without creating output',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aco-release-docs-test-'));try{const archive=join(dir,'archive'),out=join(dir,'site');mkdirSync(archive);await expect(buildReleaseDocs(dir,archive,out)).rejects.toThrow();expect(existsSync(out)).toBe(false)}finally{rmSync(dir,{recursive:true,force:true})}
});
