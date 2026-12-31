// Read-only verification of a user-selected private SQLite backup.
import { Database } from "bun:sqlite";
import { lstatSync, realpathSync } from "node:fs";
import { digest } from "./store";
import { OptimizerError } from "./errors";
export function verifyBackup(root:string,path:string) {
  const stat=lstatSync(path);
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077))throw new OptimizerError("INVALID_INPUT","Backup must be a private regular file");
  const db=new Database(path,{readonly:true,strict:true});
  try{
    const schemaVersion=Number(db.query("PRAGMA user_version").values()[0][0]);
    if(![1,2].includes(schemaVersion))throw new OptimizerError("INCOMPATIBLE_DATABASE","Unsupported backup schema version");
    const physicalIntegrity=db.query("PRAGMA integrity_check").values().every(row=>row[0]==="ok");
    const workspaceMatches=db.query<{root:string},[]>("SELECT root FROM workspace").get()?.root===realpathSync(root);
    let checksumFailures=0,validatedRows=0;
    const tables=["records","checkpoints",...(schemaVersion===2?["critical_events"]:[])];
    for(const table of tables)for(const row of db.query<{body:string;checksum:string},[]>(`SELECT body,checksum FROM ${table}`).iterate()){
      validatedRows++;if(digest(row.body)!==row.checksum)checksumFailures++;
    }
    for(const row of db.query<{body:string;hash:string},[]>("SELECT body,hash FROM evidence").iterate()){
      validatedRows++;if(digest(row.body)!==row.hash)checksumFailures++;
    }
    return {valid:physicalIntegrity&&workspaceMatches&&checksumFailures===0,physicalIntegrity,workspaceMatches,schemaVersion,validatedRows,checksumFailures,
      note:"Receipt rows have no content checksum in schema v2; no backup is restored or modified."};
  }finally{db.close();}
}
