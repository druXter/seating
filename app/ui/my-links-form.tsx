// app/ui/my-links-form.tsx
'use client'

import { useActionState } from 'react'
import { requestMyLinks } from '../links-actions'
import { hintClass, inputClass, labelClass, Notice, ProofOfWork, SubmitButton } from './kit'

/** Alle Buchungslinks per Mail - die Antwort verrät nicht, ob es zu der Adresse etwas gibt. */
export default function MyLinksForm() {
  const [state, action, pending] = useActionState(requestMyLinks, null)
  return (
    <form action={action} className="space-y-3" data-testid="my-links-form">
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <div>
        <label htmlFor="my-links-email" className={labelClass}>Deine E-Mail-Adresse</label>
        <input id="my-links-email" name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={state?.email} className={inputClass} />
        <p className={hintClass}>Du bekommst eine Mail mit den Links zu allen kommenden Buchungen. Bisherige Links gelten weiter.</p>
      </div>
      <ProofOfWork />
      <SubmitButton disabled={pending}>Meine Links zuschicken</SubmitButton>
    </form>
  )
}
