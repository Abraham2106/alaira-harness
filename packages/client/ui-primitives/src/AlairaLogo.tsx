import type { IconProps } from './client/icons/props.ts'
import { ALAIRA_LOGO_DATA_URL } from './alaira-logo.ts'

/**
 * Render the Alaira mark.
 * @param props.size - square edge in px (default 24).
 * @param props.className - extra class for layout placement.
 * @returns the logo image (aria-hidden; pair with the product name for accessibility).
 */
export function AlairaLogo({ size = 24, className }: IconProps) {
  return (
    <img
      src={ALAIRA_LOGO_DATA_URL}
      width={size}
      height={size}
      className={className}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  )
}
