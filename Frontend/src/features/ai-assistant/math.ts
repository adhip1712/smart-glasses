export function calculateSimpleMath(raw: string): string | null {
  const value = raw.toLowerCase().replace(/,/g, "").trim()
  const match = value.match(/^(?:(?:hey\s+)?(?:what is|what's|calculate|compute)\s+)?(-?\d+(?:\.\d+)?)\s*(times|multiplied by|multiply|plus|added to|minus|divided by|over|[x*+/-])\s*(-?\d+(?:\.\d+)?)\??$/)
  if (!match) return null
  const left=Number(match[1]), right=Number(match[3]), operator=match[2]
  let answer:number
  if (["times","multiplied by","multiply","x","*"].includes(operator)) answer=left*right
  else if (["plus","added to","+"].includes(operator)) answer=left+right
  else if (["minus","-"].includes(operator)) answer=left-right
  else { if (right===0) return "Division by zero is undefined."; answer=left/right }
  if (!Number.isFinite(answer)) return null
  const format=(number:number)=>String(Number(number.toPrecision(10)))
  return format(left)+" "+operator+" "+format(right)+" is "+format(answer)+"."
}
