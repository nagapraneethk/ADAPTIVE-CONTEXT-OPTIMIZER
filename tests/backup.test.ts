import {test,expect} from "bun:test";
import {mkdtempSync,rmSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import { Store, verifyBackup, VERSION, DATABASE_VERSION } from "../index";
import { Database } from "bun:sqlite";
test("public API backup preserves a consistent snapshot and never overwrites an existing file",()=>{
  const root=mkdtempSync(join(tmpdir(),"aco-backup-test-")),path=join(root,"original.sqlite"),backup=join(root,"backup.sqlite");
  const store=new Store(root,path);
  try{
    store.remember({task:"case",step:1,category:"critical",finding:"original evidence",source:"fixture",importance:10,verification:"verified"});
    expect(store.backup(backup).created).toBe(true);
    expect(statSync(backup).mode&0o077).toBe(0);
    expect(verifyBackup(root,backup)).toMatchObject({valid:true,schemaVersion:DATABASE_VERSION,checksumFailures:0});
    store.remember({task:"case",step:2,category:"critical",finding:"later evidence",source:"fixture",importance:10,verification:"verified"});
    expect(()=>store.backup(backup)).toThrow();
    const restored=new Store(root,backup);
    try{expect(restored.retrieve("case","").critical!.map(r=>r.finding)).toEqual(["original evidence"]);}finally{restored.close();}
    const writer=new Database(backup);writer.run("UPDATE records SET checksum='damaged'");writer.close();
    expect(verifyBackup(root,backup)).toMatchObject({valid:false,checksumFailures:1});
    expect(VERSION).toMatch(/^1\.0\.0(?:-dev)?$/);
  }finally{store.close();rmSync(root,{recursive:true,force:true});}
});
