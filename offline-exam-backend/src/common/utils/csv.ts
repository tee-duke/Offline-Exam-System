export function csvEscape(value:unknown){let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text=`'${text}`;return `"${text.replace(/"/g,'""')}"`}
export function score(total:number,correct:number,answered:number){return {correct,incorrect:answered-correct,unanswered:total-answered,percentage:total===0?0:correct/total*100}}
