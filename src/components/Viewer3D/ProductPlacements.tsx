import { useMemo } from 'react'
import { Text } from '@react-three/drei'
import { useAppStore } from '../../store/useAppStore'

const CATEGORY_COLORS: Record<string, string> = {
  doors: '#f97316',
  windows: '#38bdf8',
  'plumbing-fixtures': '#14b8a6',
  'hvac-equipment': '#a78bfa',
  'kitchen-bath': '#eab308',
  flooring: '#84cc16',
  lighting: '#facc15',
}

const CATEGORY_TO_TRADE_LAYER: Record<string, string> = {
  doors: 'doors-windows',
  windows: 'doors-windows',
  'plumbing-fixtures': 'plumbing',
  'hvac-equipment': 'hvac',
  'kitchen-bath': 'furniture',
  flooring: 'flooring',
  lighting: 'lighting',
}

const NODE_LABEL_COLOR: Record<string, string> = {
  assembly: '#f8fafc',
  subassembly: '#bae6fd',
  part: '#c7d2fe',
  fastener: '#fde68a',
  'material-layer': '#bbf7d0',
}

export default function ProductPlacements() {
  const placements = useAppStore((s) => s.productPlacements) ?? []
  const productCatalog = useAppStore((s) => s.productCatalog) ?? []
  const componentInstances = useAppStore((s) => s.componentInstances) ?? []
  const selectedComponentInstanceId = useAppStore((s) => s.selectedComponentInstanceId)
  const setSelectedComponentInstanceId = useAppStore((s) => s.setSelectedComponentInstanceId)
  const explodedView = useAppStore((s) => s.explodedView)
  const nameplates = useAppStore((s) => s.nameplates)
  const tradeLayers = useAppStore((s) => s.tradeLayers)

  const visibleTradeLayers = useMemo(
    () => new Set(tradeLayers.filter((l) => l.visible).map((l) => l.id)),
    [tradeLayers],
  )

  const items = useMemo(() => {
    return placements
      .map((placement) => {
        const product = productCatalog.find((p) => p.id === placement.productId)
        if (!product) return null
        const tradeLayerId = CATEGORY_TO_TRADE_LAYER[product.category] ?? 'furniture'
        if (!visibleTradeLayers.has(tradeLayerId)) return null
        return { placement, product }
      })
      .filter(Boolean) as Array<{
      placement: typeof placements[number]
      product: typeof productCatalog[number]
    }>
  }, [placements, productCatalog, visibleTradeLayers])

  const componentById = useMemo(() => {
    const m = new Map<string, (typeof componentInstances)[number]>()
    for (const ci of componentInstances) m.set(ci.id, ci)
    return m
  }, [componentInstances])

  const worldPositionOf = (id: string): [number, number, number] | null => {
    const node = componentById.get(id)
    if (!node) return null
    if (!node.parentId) return node.position
    const parent = worldPositionOf(node.parentId)
    if (!parent) return node.position
    return [
      parent[0] + node.position[0],
      parent[1] + node.position[1],
      parent[2] + node.position[2],
    ]
  }

  return (
    <group>
      {items.map(({ placement, product }) => {
        const root = placement.componentInstanceId
          ? componentInstances.find((ci) => ci.id === placement.componentInstanceId)
          : null
        const explodeY = explodedView.enabled ? explodedView.factor * 0.4 : 0
        return (
        <mesh
          key={placement.id}
          position={[placement.position[0], placement.position[1] + explodeY, placement.position[2]]}
          rotation={[0, placement.rotationY, 0]}
          onClick={(e) => {
            e.stopPropagation()
            if (placement.componentInstanceId) setSelectedComponentInstanceId(placement.componentInstanceId)
          }}
          userData={{
            layer: 'products',
            productId: product.id,
            componentInstanceId: placement.componentInstanceId,
            productName: product.name,
            manufacturer: product.manufacturer,
            nodeType: root?.nodeType ?? 'assembly',
          }}
        >
          <boxGeometry args={[0.6, 0.6, 0.6]} />
          <meshStandardMaterial
            color={CATEGORY_COLORS[product.category] ?? '#94a3b8'}
            emissive={CATEGORY_COLORS[product.category] ?? '#475569'}
            emissiveIntensity={placement.componentInstanceId && placement.componentInstanceId === selectedComponentInstanceId ? 0.42 : 0.15}
            transparent
            opacity={placement.componentInstanceId && placement.componentInstanceId === selectedComponentInstanceId ? 1 : 0.9}
          />
        </mesh>
      )})}

      {nameplates.density !== 'off' && items.map(({ placement, product }) => (
        <Text
          key={`label-${placement.id}`}
          position={[placement.position[0], placement.position[1] + 0.6 + (explodedView.enabled ? explodedView.factor * 0.4 : 0), placement.position[2]]}
          fontSize={0.17 * nameplates.scale}
          color={CATEGORY_COLORS[product.category] ?? '#e2e8f0'}
          fillOpacity={nameplates.opacity}
          outlineWidth={0.02}
          outlineColor="#0f172a"
          anchorX="center"
          anchorY="bottom"
        >
          {`${product.name} • ${product.manufacturer}`}
        </Text>
      ))}

      {nameplates.density === 'all' && items.flatMap(({ placement }) => {
        const rootId = placement.componentInstanceId
        if (!rootId) return []
        const nodes = componentInstances.filter((ci) => ci.id === rootId || ci.parentId === rootId)
        return nodes.map((ci) => {
          const world = worldPositionOf(ci.id)
          if (!world) return null
          return (
            <Text
              key={`node-${ci.id}`}
              position={[world[0], world[1] + 0.25 + (explodedView.enabled ? explodedView.factor * 0.15 : 0), world[2]]}
              fontSize={0.11 * nameplates.scale}
              color={NODE_LABEL_COLOR[ci.nodeType] ?? '#f1f5f9'}
              fillOpacity={Math.max(0.2, nameplates.opacity * 0.9)}
              outlineWidth={0.015}
              outlineColor="#020617"
              anchorX="center"
              anchorY="bottom"
            >
              {`${ci.name} (${ci.nodeType})`}
            </Text>
          )
        })
      }).filter(Boolean)}

      {nameplates.showMetricsOnSelect && items.map(({ placement, product }) => {
        if (!placement.componentInstanceId || placement.componentInstanceId !== selectedComponentInstanceId) return null
        const specEntries = Object.entries(product.specs ?? {})
        const metricsLine = specEntries.slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(' | ')
        return (
          <Text
            key={`metrics-${placement.id}`}
            position={[placement.position[0], placement.position[1] + 1.05 + (explodedView.enabled ? explodedView.factor * 0.5 : 0), placement.position[2]]}
            fontSize={0.12 * nameplates.scale}
            color="#fef08a"
            fillOpacity={Math.max(0.35, nameplates.opacity)}
            outlineWidth={0.02}
            outlineColor="#111827"
            anchorX="center"
            anchorY="bottom"
            maxWidth={5}
          >
            {metricsLine || `${product.name} | ${product.manufacturer}`}
          </Text>
        )
      })}
    </group>
  )
}
