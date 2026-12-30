import { useId, useRef, useState } from 'react'
import { askableOf, NAMES, titleOf, type Quote } from './quote'
import type { useTask } from './useTask'

// 업체의 재문의 초안 작업. 회신 창을 닫아도 이어지게 추천 카드가 들고 있음. about은 업체
export type Reinquiry = ReturnType<typeof useTask<string>> & { made?: string; unsent: boolean; held?: boolean } // unsent면 아직 보내지 않은 초안이 있음. held면 담당자가 보류한 품목

// U-074. 빠졌거나 확인되지 않은 항목을 담당자가 골라 업체에 다시 묻는 메일의 초안을 만듦
export function ReinquiryForm({ quote, reinquiry }: { quote: Quote; reinquiry: Reinquiry }) {
  const { task, made, unsent, held, start, recheck } = reinquiry
  const ended = held && reinquiry.stuck?.paused ? undefined : reinquiry.stuck // 보류해서 기다리는 것은 실패가 아님
  const stuck = ended?.about === quote.rfqVendorId ? ended : undefined
  const askable = askableOf(quote)
  const [picked, setPicked] = useState<string[]>() // 없으면 닫힘
  const box = useRef<HTMLElement>(null)
  const id = useId()
  const mine = task?.about === quote.rfqVendorId
  const chosen = askable.filter((a) => picked?.includes(a.name)).map((a) => a.name)
  const open = (names?: string[]) => {
    box.current!.focus({ preventScroll: true }) // 누른 버튼이 사라짐
    setPicked(names)
  }
  if (!askable.length) return null

  return (
    <section ref={box} tabIndex={-1} aria-label={`${titleOf(quote)} 업체에 다시 묻기`}>
      <div role="status">
        {mine && !stuck && <p>{held ? '보류 중이라 재문의 메일 초안을 쓰지 않고 있어요. 재개하면 써요.' : '재문의 메일 초안을 쓰고 있어요.'}</p>}
        {!task && !stuck && made === quote.rfqVendorId && !picked && <p>재문의 메일 초안을 만들었어요. 이 창을 닫고 재문의 메일 보기에서 확인해 주세요.</p>}
        {stuck && <p className="err">{stuck.text}</p>}
        {task && !mine && <p className="note">{ended ? '다른 업체의 재문의 초안을 다 썼는지 확인하지 못했어요. 이 창을 닫고 먼저 확인해 주세요.' : held ? '보류 중이라 다른 업체의 재문의 초안을 쓰지 않고 있어요. 재개해서 끝난 뒤에 만들 수 있어요.' : '다른 업체의 재문의 초안을 쓰고 있어요. 끝난 뒤에 만들 수 있어요.'}</p>}
      </div>
      {stuck?.recheck && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus({ preventScroll: true }); recheck() }}>초안 다시 확인</button>}
      {!task && !picked && <p><button type="button" className="link" aria-label={`${titleOf(quote)} 업체에 다시 묻기`} onClick={() => open(askable.filter((a) => a.needed).map((a) => a.name))}>업체에 다시 묻기</button></p>}
      {!task && picked && (
        <form className="resolve" aria-label="업체에 다시 묻기" onSubmit={(e) => { e.preventDefault(); open(); start({ rfqVendorId: quote.rfqVendorId, missingFields: chosen }, quote.rfqVendorId) }}>
          <fieldset>
            <legend>다시 물어볼 항목</legend>
            {askable.map(({ name }) => (
              <label key={name}>
                <input type="checkbox" checked={picked.includes(name)} onChange={(e) => setPicked(e.target.checked ? [...picked, name] : picked.filter((x) => x !== name))} />
                <span>{NAMES[name]}</span>
              </label>
            ))}
          </fieldset>
          {unsent && <p>아직 보내지 않은 재문의 초안이 있어요. 다시 만들면 새 내용으로 바뀌어요.</p>}
          <p id={id} className="note">초안을 확인하고 승인하기 전에는 메일이 나가지 않아요. 재문의 메일은 업체마다 3번까지 보낼 수 있어요.</p>
          <button type="submit" className="btn btn-pri" disabled={!chosen.length} aria-describedby={id}>재문의 초안 만들기</button>
          <button type="button" className="btn btn-sec" onClick={() => open()}>그만두기</button>
        </form>
      )}
    </section>
  )
}
