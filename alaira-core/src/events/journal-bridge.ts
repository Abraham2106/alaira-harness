/**
 * Publish one campaign event for every journal step, without changing the journal or the loop (ADR-D6).
 * The journal stays the source of truth: an event is published only after its step is durably appended.
 */
import type { JournalStore } from '../stores/journal-store.ts'
import { eventFromJournalStep } from './catalog.ts'
import type { CampaignEventSink } from './sink.ts'

/**
 * Wrap a journal so that each successful `appendStep` also publishes the derived event.
 * @param journal Durable journal; all other methods pass through unchanged.
 * @param sink Destination; failures inside it never reach the caller (wrap it with `guardedSink`).
 * @param newId Event identifier source, injected for deterministic tests.
 */
export function observeJournal(journal: JournalStore, sink: CampaignEventSink, newId: () => string): JournalStore {
  return {
    appendStep(campaignId, roundNumber, step, payload) {
      const record = journal.appendStep(campaignId, roundNumber, step, payload)
      try { sink.publish(eventFromJournalStep(record, newId())) } catch (_observerError) { /* observability never alters a campaign */ }
      return record
    },
    readSteps: () => journal.readSteps(),
    resumeState: campaignId => journal.resumeState(campaignId),
    promotionKey: (campaignId, roundNumber, kind, artifactDigest) => journal.promotionKey(campaignId, roundNumber, kind, artifactDigest),
    hasPromotion: key => journal.hasPromotion(key),
    commitPromotion: (key, roundNumber) => journal.commitPromotion(key, roundNumber),
    listPromotionKeys: () => journal.listPromotionKeys(),
    lastRoundNumber: campaignId => journal.lastRoundNumber(campaignId),
  }
}
