/** Durable file deliveries produced by the present tool. */
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'

/** A complete, session-owned document revision, independent of workspace files. */
export interface ArtifactRevision {
  id: ToolCallId
  callId: ToolCallId
  turn: number
  title: string
  format: 'svg' | 'markdown' | 'html'
  revision: number
  content: string
}

/** A declared filesystem file whose current contents remain at its source path. */
export interface PresentedFile {
  /** Original absolute path or path relative to the Session working directory. */
  path: string
  /** Optional description supplied by the model. */
  description?: string
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Complete artifact revisions; the existing session log owns retention and replay. */
    'artifacts/revision': ArtifactRevision
    /** Declared filesystem files from a successful final present result, including nested calls. */
    'deliverables/presented': { turn: number; callId: ToolCallId; files: PresentedFile[] }
  }
}
