import { memo, useEffect, useMemo, useState } from 'react';
import type { Activity, SportFilter } from '../types';
import { useLocale } from '../hooks/useLocale';
import { extractArea, extractProvince } from '../hooks/useActivities';

interface ChinaMapProps {
  activities: Activity[];
  filter: SportFilter;
  onSelectProvince?: (province: string | null) => void;
  selectedProvince?: string | null;
}

type GeoFeature = {
  type: 'Feature';
  properties: { name: string; adcode: number };
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][][];
  };
};

type Bounds = {
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
};

// The map follows the country of the most recent located activity.
const MAPS = {
  cn: {
    load: () => import('../assets/china-provinces.json'),
    bounds: { minLng: 73, maxLng: 136, minLat: 15, maxLat: 54 },
    unit: { zh: '省份', en: 'provinces' },
  },
  sg: {
    load: () => import('../assets/singapore-regions.json'),
    bounds: { minLng: 103.59, maxLng: 104.11, minLat: 1.13, maxLat: 1.51 },
    unit: { zh: '大区', en: 'regions' },
  },
};

// Simple equirectangular projection
function project(
  lng: number,
  lat: number,
  w: number,
  h: number,
  b: Bounds
): [number, number] {
  const x = ((lng - b.minLng) / (b.maxLng - b.minLng)) * w;
  const y = h - ((lat - b.minLat) / (b.maxLat - b.minLat)) * h;
  return [x, y];
}

function ringToPath(ring: number[][], w: number, h: number, b: Bounds): string {
  return (
    ring
      .map(([lng, lat], i) => {
        const [x, y] = project(lng, lat, w, h, b);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

function featureToPath(
  feature: GeoFeature,
  w: number,
  h: number,
  b: Bounds
): string {
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') {
    return (coordinates as unknown as number[][][])
      .map((r) => ringToPath(r, w, h, b))
      .join(' ');
  }
  // MultiPolygon
  return (coordinates as unknown as number[][][][])
    .flatMap((poly) => poly.map((r) => ringToPath(r, w, h, b)))
    .join(' ');
}

export const ChinaMap = memo(function ChinaMap({
  activities,
  filter,
  onSelectProvince,
  selectedProvince,
}: ChinaMapProps) {
  const { locale } = useLocale();
  const [hoveredProvince, setHoveredProvince] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{
    key: string;
    features: GeoFeature[];
  } | null>(null);

  const SVG_W = 260;
  const SVG_H = 190;

  const mapKey = useMemo(() => {
    let latest: Activity | null = null;
    for (const a of activities) {
      if (
        extractArea(a.location_country) &&
        (!latest || a.start_date_local > latest.start_date_local)
      )
        latest = a;
    }
    return latest && !extractProvince(latest.location_country) ? 'sg' : 'cn';
  }, [activities]);
  const geo = MAPS[mapKey];
  const features = useMemo(
    () => (loaded?.key === mapKey ? loaded.features : []),
    [loaded, mapKey]
  );

  // Lazy-load GeoJSON to keep initial bundle small
  useEffect(() => {
    let cancelled = false;
    MAPS[mapKey].load().then((mod) => {
      if (cancelled) return;
      const raw = (mod.default as { features: GeoFeature[] }).features;
      // Exclude non-province geometry (e.g. nine-dash line 100000_JD with empty name)
      setLoaded({
        key: mapKey,
        features: raw.filter((f) => Boolean(f.properties.name)),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [mapKey]);

  const paths = useMemo(
    () =>
      features.map((feature) => ({
        ...feature.properties,
        path: featureToPath(feature, SVG_W, SVG_H, geo.bounds),
      })),
    [features, geo]
  );

  // Build area → activity count map
  const provinceCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of activities) {
      const p = extractArea(a.location_country);
      if (p) map.set(p, (map.get(p) ?? 0) + 1);
    }
    return map;
  }, [activities]);

  // Drop a selection that is not on the map currently shown
  useEffect(() => {
    if (selectedProvince && !provinceCount.has(selectedProvince))
      onSelectProvince?.(null);
  }, [selectedProvince, provinceCount, onSelectProvince]);

  const displayProvince = hoveredProvince ?? selectedProvince;
  const displayCount = displayProvince
    ? (provinceCount.get(displayProvince) ?? 0)
    : 0;

  function handleClick(name: string) {
    if (!onSelectProvince) return;
    const visited = (provinceCount.get(name) ?? 0) > 0;
    if (!visited) return;
    onSelectProvince(selectedProvince === name ? null : name);
  }

  return (
    <div
      role="region"
      aria-label={locale === 'zh' ? '足迹地图' : 'Footprint map'}
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5"
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">
          {locale === 'zh' ? '足迹地图' : 'Footprint Map'}
        </h2>
        <div className="flex items-center gap-2 text-xs text-[var(--color-muted)]">
          {selectedProvince ? (
            <button
              onClick={() => onSelectProvince?.(null)}
              className="flex items-center gap-1 text-[var(--color-accent)] transition-opacity hover:opacity-70"
            >
              <svg
                className="h-3 w-3"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
              {locale === 'zh' ? '清除筛选' : 'Clear'}
            </button>
          ) : (
            <>
              <span className="font-mono font-bold text-[var(--color-accent)]">
                {paths.filter((f) => provinceCount.has(f.name)).length}
              </span>
              <span>
                / {features.length || '–'} {geo.unit[locale]}
              </span>
            </>
          )}
        </div>
      </div>

      {/* SVG Map — aspect-ratio wrapper prevents stretching */}
      <div className="relative" style={{ aspectRatio: `${SVG_W} / ${SVG_H}` }}>
        <svg
          key={filter}
          role="group"
          aria-label={
            locale === 'zh' ? '按省份筛选路线' : 'Filter routes by province'
          }
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          width="100%"
          height="100%"
          style={{ display: 'block', position: 'absolute', inset: 0 }}
        >
          {paths.map((feature) => {
            const name = feature.name;
            const count = provinceCount.get(name) ?? 0;
            const visited = count > 0;
            const isHovered = hoveredProvince === name;
            const isSelected = selectedProvince === name;

            let fill: string;
            if (visited) {
              if (isSelected) {
                fill = 'var(--color-accent)';
              } else if (isHovered) {
                fill =
                  'color-mix(in srgb, var(--color-accent) 80%, transparent)';
              } else if (selectedProvince) {
                // dim other provinces when one is selected
                fill =
                  'color-mix(in srgb, var(--color-accent) 25%, transparent)';
              } else {
                fill =
                  'color-mix(in srgb, var(--color-accent) 55%, transparent)';
              }
            } else {
              fill = 'var(--color-border)';
            }

            return (
              <path
                key={feature.adcode}
                d={feature.path}
                fill={fill}
                stroke="var(--color-bg)"
                strokeWidth="0.5"
                className={`province-path transition-all duration-150 ${visited ? 'cursor-pointer' : 'cursor-default'}`}
                onMouseEnter={() => setHoveredProvince(name)}
                onMouseLeave={() => setHoveredProvince(null)}
                role={visited && onSelectProvince ? 'button' : undefined}
                tabIndex={visited && onSelectProvince ? 0 : undefined}
                aria-label={`${name} · ${count} ${locale === 'zh' ? '次活动' : 'activities'}`}
                aria-pressed={
                  visited && onSelectProvince ? isSelected : undefined
                }
                onFocus={() => setHoveredProvince(name)}
                onBlur={() => setHoveredProvince(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handleClick(name);
                  }
                }}
                onClick={() => handleClick(name)}
              />
            );
          })}
        </svg>
      </div>

      {/* Tooltip */}
      <div className="mt-1.5 h-4 text-xs text-[var(--color-muted)]">
        {displayProvince && (
          <>
            <span className="font-medium text-[var(--color-text)]">
              {displayProvince}
            </span>
            {displayCount > 0 && (
              <span className="ml-1.5">
                {displayCount} {locale === 'zh' ? '次' : 'activities'}
              </span>
            )}
            {selectedProvince === displayProvince && !hoveredProvince && (
              <span className="ml-1.5 text-[var(--color-accent)]">
                {locale === 'zh' ? '（已筛选）' : '(filtered)'}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
});
