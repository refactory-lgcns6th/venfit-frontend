// 보내지 않은 글. 로그인하러 나갔다 와도 남게 탭이 닫힐 때까지 둠
// 같은 탭에서 다른 사람이 로그인해도 보이지 않게 사번으로 나눔. 대화 ID가 없으면 새 대화
const keyOf = (empNo: string, conversationId = '') => `unsent ${empNo} ${conversationId}`

export const unsentOf = (empNo: string, conversationId?: string) => sessionStorage.getItem(keyOf(empNo, conversationId)) ?? ''

export function keepUnsent(empNo: string, conversationId: string | undefined, text: string) {
  if (text) sessionStorage.setItem(keyOf(empNo, conversationId), text)
  else sessionStorage.removeItem(keyOf(empNo, conversationId))
}

// 첫 문장을 보내 대화가 생기면, 답을 기다리며 쓰던 글을 그 대화로 옮김
export function moveUnsent(empNo: string, conversationId: string) {
  keepUnsent(empNo, conversationId, unsentOf(empNo))
  keepUnsent(empNo, undefined, '')
}
