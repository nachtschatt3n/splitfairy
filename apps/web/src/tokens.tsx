import {errorText} from './i18n/errors.js';
import {t} from './i18n/tokens.js';
import {t as common} from './i18n/common.js';
import {useEffect,useState,type FormEvent} from 'react';
import {Copy,KeyRound,Trash2} from 'lucide-react';
import {api,type AccessToken} from './api.js';
import {Button,fmt} from './common.js';

/** What to paste into each assistant's setup; the same in every language but for the remark. */
const claudeSetup=(mcpUrl:string,remark:string)=>[
 `export SPLITFAIRY_PAT=…  # ${remark}`,// i18n-ignore: a command
 `claude mcp add --transport http splitfairy ${mcpUrl} \\`,// i18n-ignore: a command
 '  --header "Authorization: Bearer $SPLITFAIRY_PAT"',// i18n-ignore: a command
].join('\n');
const codexSetup=(mcpUrl:string)=>`[mcp_servers.splitfairy]
url = "${mcpUrl}"
bearer_token_env_var = "SPLITFAIRY_PAT"`;

/** Personal access tokens for AI assistants (MCP) and scripts (REST); a new token is shown once. */
export function AccessTokens(){
 const [tokens,setTokens]=useState<AccessToken[]|null>(null),[name,setName]=useState(''),[fresh,setFresh]=useState<string|null>(null),[error,setError]=useState(''),[copied,setCopied]=useState('');
 const load=()=>api.tokens().then(setTokens).catch(()=>setError(t.needConnection));
 useEffect(()=>{void load();},[]);
 const mcpUrl=`${location.origin}/mcp`;
 const copy=async(value:string,what:string)=>{try{await navigator.clipboard.writeText(value);setCopied(what);setTimeout(()=>setCopied(''),2500);}catch{setCopied('');}};
 const create=async(e:FormEvent)=>{e.preventDefault();setError('');try{const made=await api.createToken(name.trim()||t.assistant);setFresh(made.token);setName('');await load();}catch(err){setError(errorText(err,t.couldNotCreate));}};
 const revoke=async(token:AccessToken)=>{if(!window.confirm(t.confirmRevoke(token.name)))return;await api.revokeToken(token.id);if(fresh?.startsWith(token.prefix))setFresh(null);await load();};
 return <div className="settings-block tokens-block"><span className="eyebrow">{t.title}</span>
  <p>{t.lead(mcpUrl,`${location.origin}/api/v1`)}</p>
  {fresh&&<div className="token-fresh" role="status"><strong>{t.copyNow}</strong>
   <div className="token-value"><code>{fresh}</code><Button kind="secondary" onClick={()=>void copy(fresh,'token')}><Copy size={15}/> {copied==='token'?t.copied:t.copy}</Button></div>
   <p className="helper">{t.claude}</p>
   <pre className="snippet">{claudeSetup(mcpUrl,t.tokenAbove)}</pre>
   <p className="helper">{t.codex('~/.codex/config.toml')}</p>
   <pre className="snippet">{codexSetup(mcpUrl)}</pre>
   <p className="helper">{t.openClaw}</p>
  </div>}
  <form className="token-form" onSubmit={create}><label>{common.name}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t.example} maxLength={80}/></label><Button type="submit"><KeyRound size={16}/> {t.create}</Button></form>
  {error&&<p className="form-error" role="alert">{error}</p>}
  {tokens&&tokens.length>0&&<ul className="token-list" aria-label={t.yours}>{tokens.map(token=><li key={token.id}><span><strong>{token.name}</strong><small><code>{token.prefix}…</code> · {t.created(fmt(token.createdAt.slice(0,10)))} · {token.lastUsedAt?t.lastUsed(fmt(token.lastUsedAt.slice(0,10))):t.neverUsed}</small></span><button type="button" className="icon-button subtle" aria-label={t.revoke(token.name)} onClick={()=>void revoke(token)}><Trash2 size={16}/></button></li>)}</ul>}
 </div>;
}
