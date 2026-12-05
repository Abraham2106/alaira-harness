import { AlairaLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the Alaira mark with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the Alaira mark.
 */
export function OfficialBrandMark({ size, className }: SidebarBrandMarkOwnerProps & { className?: string }) {
  return <AlairaLogo size={size} className={className} />
}

/**
 * Render the Alaira name without its independently slotted mark.
 * @returns the product name.
 */
export function OfficialBrandName() {
  return <span>Alaira</span>
}
