// Disposable loopback OCI fixture. Exercises Buildx without a daemon or registry credentials.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { strict as assert } from 'node:assert'

const digest = (body:string) => 'sha256:' + createHash('sha256').update(body).digest('hex')
const mediaType = 'application/vnd.oci.image.index.v1+json'
const platform={os:'linux',architecture:'amd64'}
const config=JSON.stringify({...platform,rootfs:{type:'layers',diff_ids:[]}})
const manifestType='application/vnd.oci.image.manifest.v1+json'
const manifest=JSON.stringify({schemaVersion:2,mediaType:manifestType,layers:[],
  config:{mediaType:'application/vnd.oci.image.config.v1+json',digest:digest(config),size:config.length}})
const index = JSON.stringify({schemaVersion:2,mediaType,manifests:[
  {platform,mediaType:manifestType,digest:digest(manifest),size:manifest.length}
]})
const tested = digest(index)
const version = 'v1.2.3'
const refs = new Map([[tested,index],['sha-synthetic',index],[digest(manifest),manifest],[digest(config),config]])
let writes=0
const server=createServer(async (req,res)=>{
  const ref = /^\/v2\/test\/(?:manifests|blobs)\/([^?]+)/.exec(req.url??'')?.[1]
  if(req.method==='PUT' && ref===version){
    let body=''
    for await(const chunk of req) body+=chunk
    writes++
    refs.set(ref,body)
    res.writeHead(201,{'Docker-Content-Digest':digest(body)}).end()
    return
  }
  const body = ref && refs.get(ref)
  if(!body) {res.writeHead(404).end(); return}
  res.writeHead(200,{'Content-Type':JSON.parse(body).mediaType??'application/octet-stream','Content-Length':Buffer.byteLength(body),'Docker-Content-Digest':digest(body)}).end(body)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const home=mkdtempSync(join(tmpdir(),'sf-registry-'))
try {
  const addr=server.address()
  assert(addr&&typeof addr!=='string')
  const env={PATH:process.env.PATH,HOME:home,DOCKER_CONFIG:home,IMAGE:'127.0.0.1:'+addr.port+'/test',IMAGE_DIGEST:tested,GITHUB_REF_NAME:version}
  const promote=async()=> (await once(spawn('bash',['scripts/engineering/promote.sh'],{env,stdio:'inherit',timeout:15000}),'exit'))[0]
  assert.equal(await promote(),0)
  assert.equal(refs.get(version),index)
  assert.equal(await promote(),0)
  assert.equal(writes,1)
  refs.set(version,JSON.stringify({...JSON.parse(index),annotations:{other:'image'}}))
  refs.set(digest(refs.get(version)!),refs.get(version)!)
  assert.equal(await promote(),1)
  assert.equal(writes,1)
  console.log('Digest preserved, retry skipped and conflicting tag refused')
} finally {
  server.close()
  rmSync(home,{recursive:true,force:true})
}
