import {
  ShoppingCart, Package, Warehouse, Users, Banknote, Calculator, Truck, Handshake, Megaphone,
  FolderKanban, Building, LifeBuoy, UtensilsCrossed, CalendarClock, Factory, Pill, Repeat, Boxes, Monitor, Tags,
  type LucideIcon,
} from 'lucide-react'

/** Icon names used by the API's app registry (config/bos_apps.php). */
const icons: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  package: Package,
  warehouse: Warehouse,
  users: Users,
  banknote: Banknote,
  calculator: Calculator,
  truck: Truck,
  handshake: Handshake,
  megaphone: Megaphone,
  'folder-kanban': FolderKanban,
  building: Building,
  'life-buoy': LifeBuoy,
  utensils: UtensilsCrossed,
  'calendar-clock': CalendarClock,
  factory: Factory,
  tags: Tags,
  pill: Pill,
  repeat: Repeat,
  monitor: Monitor,
}

export const appIcon = (name: string): LucideIcon => icons[name] ?? Boxes
