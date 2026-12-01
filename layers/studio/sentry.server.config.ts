import * as Sentry from '@sentry/nuxt'
import { ERROR_TRACKING_DEFAULTS, isRequestRefusal, readTracesSampleRate, scrubErrorEvent, scrubTransactionEvent, tracesSampler } from './shared/error-tracking'

const { dsn, environment, tracesSampleRate } = useRuntimeConfig().public.errorTracking
const rate = readTracesSampleRate(tracesSampleRate)

if (dsn) {
  Sentry.init({
    ...ERROR_TRACKING_DEFAULTS,
    dsn,
    environment: environment || undefined,
    includeServerName: false,
    beforeSend: (event, hint) => isRequestRefusal(hint.originalException) ? null : scrubErrorEvent(event),
    tracesSampler: context => tracesSampler(context, rate),
    beforeSendTransaction: event => scrubTransactionEvent(event),
  })
}
