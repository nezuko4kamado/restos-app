import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage, type Language } from '@/lib/i18n'
import {
  clearPendingIapReturn,
  getPendingIapReturn,
  identifyTwinrUser,
  IAP_RETURN_EVENT,
  SUBSCRIPTION_REFRESH_EVENT,
} from '@/lib/twinrIap'

const TEXT: Record<Language, { activated: string; activatedDesc: string; pending: string; failed: string }> = {
  it: {
    activated: '🎉 Abbonamento attivato',
    activatedDesc: 'Il tuo piano {plan} è ora attivo.',
    pending: 'Acquisto completato. Accedi per attivare il tuo piano.',
    failed: 'Non è stato possibile attivare il piano. Contattaci se il problema persiste.',
  },
  en: {
    activated: '🎉 Subscription activated',
    activatedDesc: 'Your {plan} plan is now active.',
    pending: 'Purchase completed. Sign in to activate your plan.',
    failed: 'We could not activate your plan. Please contact us if the problem continues.',
  },
  es: {
    activated: '🎉 Suscripción activada',
    activatedDesc: 'Tu plan {plan} ya está activo.',
    pending: 'Compra completada. Inicia sesión para activar tu plan.',
    failed: 'No hemos podido activar tu plan. Contáctanos si el problema continúa.',
  },
  fr: {
    activated: '🎉 Abonnement activé',
    activatedDesc: 'Votre formule {plan} est maintenant active.',
    pending: 'Achat effectué. Connectez-vous pour activer votre formule.',
    failed: "Nous n'avons pas pu activer votre formule. Contactez-nous si le problème persiste.",
  },
  de: {
    activated: '🎉 Abonnement aktiviert',
    activatedDesc: 'Ihr {plan}-Plan ist jetzt aktiv.',
    pending: 'Kauf abgeschlossen. Melden Sie sich an, um Ihren Plan zu aktivieren.',
    failed: 'Ihr Plan konnte nicht aktiviert werden. Kontaktieren Sie uns, falls das Problem weiterhin besteht.',
  },
  lt: {
    activated: '🎉 Prenumerata aktyvuota',
    activatedDesc: 'Jūsų {plan} planas dabar aktyvus.',
    pending: 'Pirkimas baigtas. Prisijunkite, kad aktyvuotumėte planą.',
    failed: 'Nepavyko aktyvuoti plano. Jei problema kartojasi, susisiekite su mumis.',
  },
}

const PLAN_LABEL: Record<string, string> = { basic: 'Basic', pro: 'Pro', premium: 'Premium' }

function claimErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null
  const context = (error as { context?: { status?: number } }).context
  return typeof context?.status === 'number' ? context.status : null
}

function isPermanentClaimFailure(error: unknown, data: { error?: string } | null): boolean {
  const status = claimErrorStatus(error)
  if (status === 400 || status === 404) return true
  const code = data?.error
  return code === 'invalid_claim_token' || code === 'claim_not_available' || code === 'invalid_json'
}

async function waitForAttributedPlan(expectedPlan: string | null): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return expectedPlan

  for (let attempt = 0; attempt < 6; attempt++) {
    const { data } = await supabase
      .from('user_subscriptions')
      .select('subscription_type')
      .eq('user_id', user.id)
      .maybeSingle()
    const plan = data?.subscription_type ?? null
    if (plan && plan !== 'free' && (!expectedPlan || plan === expectedPlan)) {
      return plan
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  return expectedPlan
}

/**
 * Handles the return from a Twinr native in-app purchase.
 * Mounted once in the app shell so it works on every route the load_url can land on.
 */
export function IapReturnHandler() {
  const { user, loading, isDemoMode } = useAuth()
  const { language } = useLanguage()
  const busy = useRef(false)
  const pendingNoticeShown = useRef(false)
  const trigger = useRef(0)
  const rerun = useRef<(() => void) | null>(null)

  useEffect(() => {
    const onReturn = () => rerun.current?.()
    window.addEventListener(IAP_RETURN_EVENT, onReturn)
    return () => window.removeEventListener(IAP_RETURN_EVENT, onReturn)
  }, [])

  useEffect(() => {
    const isRealUser = !!user && !isDemoMode && user.id !== 'demo-user-000'
    if (!isRealUser || !user) return
    void identifyTwinrUser({ id: user.id, email: user.email })
  }, [user, isDemoMode])

  useEffect(() => {
    let cancelled = false

    const process = async () => {
      const pending = getPendingIapReturn()
      if (!pending || busy.current || loading) return
      const text = TEXT[language] ?? TEXT.en

      const isRealUser = !!user && !isDemoMode && user.id !== 'demo-user-000'
      if (!isRealUser) {
        if (!pendingNoticeShown.current && !loading) {
          pendingNoticeShown.current = true
          toast.info(text.pending)
        }
        return
      }

      busy.current = true
      try {
        let plan = pending.plan
        if (pending.claimToken) {
          const { data, error } = await supabase.functions.invoke('claim-iap-purchase', {
            body: { claim_token: pending.claimToken },
          })
          if (error || !data?.success) {
            console.error('[Twinr IAP] Claim failed:', error ?? data)
            if (isPermanentClaimFailure(error, data ?? null)) {
              clearPendingIapReturn()
            }
            if (!cancelled) toast.error(text.failed)
            return
          }
          plan = data.plan ?? plan
        } else if (pending.success) {
          // Direct attribution: the webhook already upgraded the user. Wait until it lands.
          plan = (await waitForAttributedPlan(pending.plan)) ?? plan
        }

        clearPendingIapReturn()
        window.dispatchEvent(new Event(SUBSCRIPTION_REFRESH_EVENT))
        toast.success(text.activated, {
          description: text.activatedDesc.replace('{plan}', PLAN_LABEL[plan ?? ''] ?? plan ?? ''),
        })
      } finally {
        busy.current = false
      }
    }

    rerun.current = () => {
      trigger.current += 1
      void process()
    }
    void process()

    return () => {
      cancelled = true
    }
  }, [user, loading, isDemoMode, language])

  return null
}

export default IapReturnHandler
