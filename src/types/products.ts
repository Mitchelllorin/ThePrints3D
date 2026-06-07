export type ProductCategory =
  | 'doors'
  | 'windows'
  | 'plumbing-fixtures'
  | 'hvac-equipment'
  | 'kitchen-bath'
  | 'flooring'
  | 'lighting'

export interface ProductCatalogItem {
  id: string
  manufacturer: string
  category: ProductCategory
  name: string
  modelUrl: string
  specs: Record<string, string>
  affiliateUrl: string
}

export type ComponentNodeType = 'assembly' | 'subassembly' | 'part' | 'fastener' | 'material-layer'

export interface ComponentInstance {
  id: string
  productId: string
  name: string
  manufacturer?: string
  nodeType: ComponentNodeType
  parentId: string | null
  childrenIds: string[]
  position: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
  metadata: Record<string, string>
}

export interface ExplodedViewState {
  enabled: boolean
  factor: number
}

export interface NameplateSettings {
  density: 'off' | 'minimal' | 'all'
  opacity: number
  scale: number
  showMetricsOnSelect: boolean
}

export interface ProductPlacement {
  id: string
  productId: string
  componentInstanceId?: string
  position: [number, number, number]
  rotationY: number
  placedAt: number
}
