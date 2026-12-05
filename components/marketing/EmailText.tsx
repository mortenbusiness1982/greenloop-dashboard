// Marketing email text marks its one key sentence as **…**. Show it bold; everything else stays plain text (React escapes it).
export default function EmailText({text}:{text:string}){
  return <>{text.split(/(\*\*[^*\n][^*]*?\*\*)/g).map((part,i)=>/^\*\*[^*][\s\S]*\*\*$/.test(part)
    ?<strong key={i}>{part.slice(2,-2)}</strong>:<span key={i}>{part}</span>)}</>;
}
