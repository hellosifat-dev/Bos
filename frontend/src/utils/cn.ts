import { clsx, type ClassValue } from 'clsx'

/**
 * Join conditional class names (clsx). This does NOT resolve conflicting Tailwind
 * utilities (e.g. `p-2 p-4` keeps both), so avoid passing conflicting classes.
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs)
}
