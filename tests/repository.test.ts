import {test,expect} from "bun:test";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {repositories,prepareRepository,unchangedRepository,repairReference,gradeRepository,runRepositoryTests} from "../benchmarks/repository-fixtures";
test("multi-module repository fixtures fail before repair and pass independent public/private tests",async()=>{
  const root=mkdtempSync(join(tmpdir(),"aco-repo-test-"));
  try{
    for(const f of repositories){
      const project=join(root,f.name);prepareRepository(project,f);
      expect(unchangedRepository(project,f)).toBe(true);
      expect((await runRepositoryTests(project)).exitCode).not.toBe(0);
      expect((await gradeRepository(project,f,join(root,"reject-"+f.name))).passed).toBe(false);
      repairReference(project,f);
      expect(unchangedRepository(project,f)).toBe(false);
      expect((await gradeRepository(project,f,join(root,"grade-"+f.name))).passed).toBe(true);
      writeFileSync(join(project,"service.ts"),"throw new Error('not executed');");
      expect((await gradeRepository(project,f,join(root,"reject2-"+f.name))).passed).toBe(false);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("approved equivalent pure repairs are independently tested; changed imports, expressions and tests are rejected",async()=>{
  const root=mkdtempSync(join(tmpdir(),"aco-repo-variants-"));
  try{
    const f=repositories[0],project=join(root,"project");
    prepareRepository(project,f);repairReference(project,f);
    for(let i=0;i<f.files["service.ts"].approved.length;i++){
      writeFileSync(join(project,"service.ts"),f.files["service.ts"].approved[i]);
      expect((await gradeRepository(project,f,join(root,"variant-"+i))).passed).toBe(true);
    }
    writeFileSync(join(project,"service.ts"),f.files["service.ts"].after.replace("Math.min(stock(total, reserved), requested)","Math.min(stock(total,reserved),requested)"));
    expect((await gradeRepository(project,f,join(root,"spacing"))).passed).toBe(true);
    writeFileSync(join(project,"service.ts"),f.files["service.ts"].after.replace("./core","./other"));
    expect((await gradeRepository(project,f,join(root,"import"))).passed).toBe(false);
    writeFileSync(join(project,"service.ts"),f.files["service.ts"].after.replace("Math.min","Math.max"));
    expect((await gradeRepository(project,f,join(root,"wrong"))).passed).toBe(false);
    repairReference(project,f);writeFileSync(join(project,"public.test.ts"),"");
    expect((await gradeRepository(project,f,join(root,"test"))).passed).toBe(false);
  }finally{rmSync(root,{recursive:true,force:true});}
});
