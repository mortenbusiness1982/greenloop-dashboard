// Marketing email text: **…** is shown bold and lines starting with "- " as a real bullet list.
// Everything else stays plain text (React escapes it).
function Inline({text}:{text:string}){
  return <>{text.split(/(\*\*[^*\n][^*]*?\*\*)/g).map((part,i)=>/^\*\*[^*][\s\S]*\*\*$/.test(part)
    ?<strong key={i}>{part.slice(2,-2)}</strong>:<span key={i}>{part}</span>)}</>;
}
export default function EmailText({text}:{text:string}){
  const lines=text.split('\n'),out:React.ReactNode[]=[];
  for(let i=0;i<lines.length;){
    if(lines[i].startsWith('- ')){
      const items:string[]=[];while(i<lines.length && lines[i].startsWith('- '))items.push(lines[i++].slice(2));
      out.push(<ul key={'u'+i} style={{listStyle:'disc',paddingLeft:'1.25em',margin:'0.25em 0',whiteSpace:'normal'}}>{items.map((it,k)=><li key={k}><Inline text={it}/></li>)}</ul>);
    }else{
      const start=i,chunk:string[]=[];while(i<lines.length && !lines[i].startsWith('- '))chunk.push(lines[i++]);
      out.push(<span key={'t'+start}><Inline text={chunk.join('\n')}/></span>);
    }
  }
  return <>{out}</>;
}
