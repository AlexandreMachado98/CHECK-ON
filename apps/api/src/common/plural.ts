/** "1 resposta" / "2 respostas": contagem com a palavra no singular ou no plural. */
export const nOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
