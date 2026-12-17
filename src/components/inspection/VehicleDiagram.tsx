'use client';


type DiagramView = 'top' | 'front' | 'rear' | 'left' | 'right';

interface DamagePin {
  id?: number;
  diagram_view: DiagramView;
  diagram_x: number;
  diagram_y: number;
  damage_type: string;
  severity: string;
  description?: string;
  is_pre_existing: boolean;
}

interface VehicleDiagramProps {
  damages: DamagePin[];
  onAddDamage: (view: DiagramView, x: number, y: number) => void;
  onSelectDamage: (damage: DamagePin) => void;
  activeView: DiagramView;
  onViewChange: (view: DiagramView) => void;
}

const VIEW_LABELS: Record<DiagramView, string> = {
  top: 'Top View',
  front: 'Front View',
  rear: 'Rear View',
  left: 'Left Side',
  right: 'Right Side',
};

const PRE_EXISTING = '#16a34a'; // polish-allow:colour-literal Fixed green identifies pre-existing damage
const SEVERITY_COLORS = {
  minor: '#d97706', // polish-allow:colour-literal Fixed amber and orange match the damage legend
  moderate: '#ea580c',
  severe: '#dc2626', // polish-allow:colour-literal Fixed red matches the severe damage legend
};

export default function VehicleDiagram({ damages, onAddDamage, onSelectDamage, activeView, onViewChange }: VehicleDiagramProps) {
  const viewDamages = damages.filter(d => d.diagram_view === activeView);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    onAddDamage(activeView, parseFloat(x.toFixed(4)), parseFloat(y.toFixed(4)));
  };

  return (
    <div className="space-y-3">
      {/* View selector tabs */}
      <div className="flex gap-1 overflow-x-auto pb-1">
        {(Object.keys(VIEW_LABELS) as DiagramView[]).map(view => (
          <button
            key={view}
            type="button"
            onClick={() => onViewChange(view)}
            aria-pressed={activeView === view}
            className={`dashboard-touch px-3 py-2 text-sm rounded-md whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              activeView === view
                ? 'bg-primary text-[var(--color-on-primary)]'
                : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
            }`}
          >
            {VIEW_LABELS[view]}
            {damages.filter(d => d.diagram_view === view).length > 0 && (
              <span className="ml-1.5 inline-flex items-center justify-center size-5 rounded-full bg-red-500 text-white text-xs">
                {damages.filter(d => d.diagram_view === view).length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Vehicle SVG with damage pins */}
      {/* flat-allow: the vehicle diagram */}
      <div className="light-surface bg-[var(--color-white)] rounded-xl border border-neutral-200 p-4">
        <p className="text-xs text-neutral-500 mb-2 text-center">Tap on the diagram to mark damage</p>
        <svg
          viewBox="0 0 400 250"
          className="w-full cursor-crosshair focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          onClick={handleSvgClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onAddDamage(activeView, 0.5, 0.5);
            }
          }}
          role="group"
          // react-doctor-disable-next-line react-doctor/no-noninteractive-tabindex -- interactive damage-marking canvas: Enter/Space adds a pin; role="button" would be invalid with nested interactive pin children
          tabIndex={0}
          aria-label={`${VIEW_LABELS[activeView]} damage diagram. Press Enter to add damage at center.`}

        >
          {/* Vehicle outline based on active view */}
          {activeView === 'top' && <TopView />}
          {activeView === 'front' && <FrontView />}
          {activeView === 'rear' && <RearView />}
          {activeView === 'left' && <SideView />}
          {activeView === 'right' && <SideView mirrored />}

          {/* Damage pins */}
          {viewDamages.map((d, i) => (
            <g
              key={d.id || i}
              transform={`translate(${d.diagram_x * 400}, ${d.diagram_y * 250})`}
              onClick={(e) => { e.stopPropagation(); onSelectDamage(d); }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                e.stopPropagation();
                onSelectDamage(d);
              }}
              role="button"
              tabIndex={0}
              aria-label={`Damage ${i + 1}`}
              className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ink"
            >
              <circle r="12" fill={d.is_pre_existing ? PRE_EXISTING : (SEVERITY_COLORS[d.severity as keyof typeof SEVERITY_COLORS] || SEVERITY_COLORS.severe)} opacity="0.9" />
              <circle r="12" fill="none" stroke="white" strokeWidth="2" />
              <text x="0" y="1" textAnchor="middle" dominantBaseline="middle" fill="white" fontSize="10" fontWeight="bold">
                {i + 1}
              </text>
            </g>
          ))}
        </svg>

        {/* Legend */}
        <div className="flex gap-4 justify-center mt-2 text-xs text-neutral-500">
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-full bg-green-600 inline-block" /> Pre-existing
          </span>
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-full bg-amber-600 inline-block" /> Minor
          </span>
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-full bg-orange-600 inline-block" /> Moderate
          </span>
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-full bg-red-600 inline-block" /> Severe
          </span>
        </div>
      </div>
    </div>
  );
}

// --- SVG Vehicle Outlines ---
const PAINT = {
  outline: '#94a3b8', // polish-allow:colour-literal Fixed vehicle outline and body on white paper
  body: '#f8fafc',
  glass: '#dbeafe', // polish-allow:colour-literal Fixed window and trim colours in inspection artwork
  trim: '#e2e8f0',
  tyre: '#64748b', // polish-allow:colour-literal Fixed wheel colours in inspection artwork
  wheel: '#475569',
  headlight: '#fef9c3', // polish-allow:colour-literal Fixed lamp colours distinguish front from rear
  taillight: '#fca5a5',
};

function TopView() {
  return (
    <g stroke={PAINT.outline} strokeWidth="1.5" fill={PAINT.body}>
      {/* Car body outline - top view */}
      <path d="M140,30 L260,30 Q280,30 285,50 L295,80 Q300,95 300,110 L300,170 Q300,185 295,200 L285,220 Q280,230 260,230 L140,230 Q120,230 115,220 L105,200 Q100,185 100,170 L100,110 Q100,95 105,80 L115,50 Q120,30 140,30 Z" />
      {/* Windshield */}
      <path d="M145,65 L255,65 L270,100 L130,100 Z" fill={PAINT.glass} stroke={PAINT.outline} />
      {/* Rear window */}
      <path d="M150,195 L250,195 L260,170 L140,170 Z" fill={PAINT.glass} stroke={PAINT.outline} />
      {/* Roof */}
      <rect x="135" y="105" width="130" height="60" rx="8" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Side mirrors */}
      <ellipse cx="95" cy="85" rx="10" ry="6" fill={PAINT.trim} />
      <ellipse cx="305" cy="85" rx="10" ry="6" fill={PAINT.trim} />
      {/* Wheels */}
      <rect x="88" y="55" width="18" height="30" rx="4" fill={PAINT.tyre} />
      <rect x="294" y="55" width="18" height="30" rx="4" fill={PAINT.tyre} />
      <rect x="88" y="175" width="18" height="30" rx="4" fill={PAINT.tyre} />
      <rect x="294" y="175" width="18" height="30" rx="4" fill={PAINT.tyre} />
    </g>
  );
}

function FrontView() {
  return (
    <g stroke={PAINT.outline} strokeWidth="1.5" fill={PAINT.body}>
      {/* Car body - front view */}
      <path d="M100,230 L100,140 Q100,120 120,110 L140,80 Q155,55 200,55 Q245,55 260,80 L280,110 Q300,120 300,140 L300,230 Z" />
      {/* Windshield */}
      <path d="M145,78 L255,78 L275,115 L125,115 Z" fill={PAINT.glass} stroke={PAINT.outline} />
      {/* Grille */}
      <rect x="140" y="170" width="120" height="25" rx="4" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Headlights */}
      <ellipse cx="120" cy="160" rx="18" ry="14" fill={PAINT.headlight} stroke={PAINT.outline} />
      <ellipse cx="280" cy="160" rx="18" ry="14" fill={PAINT.headlight} stroke={PAINT.outline} />
      {/* Bumper */}
      <rect x="105" y="200" width="190" height="20" rx="6" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Wheels */}
      <rect x="90" y="215" width="35" height="20" rx="6" fill={PAINT.tyre} />
      <rect x="275" y="215" width="35" height="20" rx="6" fill={PAINT.tyre} />
      {/* Number plate */}
      <rect x="165" y="205" width="70" height="12" rx="2" fill="white" stroke={PAINT.outline} />
    </g>
  );
}

function RearView() {
  return (
    <g stroke={PAINT.outline} strokeWidth="1.5" fill={PAINT.body}>
      {/* Car body - rear view */}
      <path d="M100,230 L100,140 Q100,120 120,110 L140,85 Q155,65 200,65 Q245,65 260,85 L280,110 Q300,120 300,140 L300,230 Z" />
      {/* Rear window */}
      <path d="M150,83 L250,83 L270,115 L130,115 Z" fill={PAINT.glass} stroke={PAINT.outline} />
      {/* Trunk */}
      <rect x="130" y="120" width="140" height="40" rx="4" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Tail lights */}
      <rect x="105" y="150" width="25" height="30" rx="4" fill={PAINT.taillight} stroke={PAINT.outline} />
      <rect x="270" y="150" width="25" height="30" rx="4" fill={PAINT.taillight} stroke={PAINT.outline} />
      {/* Bumper */}
      <rect x="105" y="200" width="190" height="20" rx="6" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Wheels */}
      <rect x="90" y="215" width="35" height="20" rx="6" fill={PAINT.tyre} />
      <rect x="275" y="215" width="35" height="20" rx="6" fill={PAINT.tyre} />
      {/* Number plate */}
      <rect x="165" y="185" width="70" height="12" rx="2" fill="white" stroke={PAINT.outline} />
      {/* Exhaust */}
      <ellipse cx="160" cy="225" rx="10" ry="5" fill={PAINT.outline} />
    </g>
  );
}

function SideView({ mirrored }: { mirrored?: boolean }) {
  return (
    <g stroke={PAINT.outline} strokeWidth="1.5" fill={PAINT.body} transform={mirrored ? 'translate(400,0) scale(-1,1)' : undefined}>
      {/* Car body - side view */}
      <path d="M50,180 L50,140 L80,140 L100,80 Q120,55 170,55 L240,55 Q270,55 280,70 L310,100 Q330,110 340,130 L350,150 L350,180 Z" />
      {/* Windows */}
      <path d="M105,82 L170,62 L240,62 Q260,62 270,72 L300,100 L105,100 Z" fill={PAINT.glass} stroke={PAINT.outline} />
      {/* Window divider (B-pillar) */}
      <line x1="200" y1="62" x2="200" y2="100" stroke={PAINT.outline} strokeWidth="3" />
      {/* Door line */}
      <line x1="200" y1="100" x2="200" y2="175" stroke={PAINT.outline} strokeWidth="1" />
      {/* Door handle */}
      <rect x="210" y="120" width="20" height="5" rx="2" fill={PAINT.outline} />
      {/* Front wheel */}
      <circle cx="110" cy="185" r="28" fill={PAINT.wheel} stroke={PAINT.tyre} strokeWidth="2" />
      <circle cx="110" cy="185" r="12" fill={PAINT.outline} />
      {/* Rear wheel */}
      <circle cx="290" cy="185" r="28" fill={PAINT.wheel} stroke={PAINT.tyre} strokeWidth="2" />
      <circle cx="290" cy="185" r="12" fill={PAINT.outline} />
      {/* Bumpers */}
      <rect x="35" y="155" width="20" height="25" rx="4" fill={PAINT.trim} stroke={PAINT.outline} />
      <rect x="345" y="155" width="20" height="25" rx="4" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Side mirror */}
      <ellipse cx="80" cy="95" rx="8" ry="5" fill={PAINT.trim} stroke={PAINT.outline} />
      {/* Headlight */}
      <rect x="40" y="135" width="15" height="18" rx="3" fill={PAINT.headlight} stroke={PAINT.outline} />
      {/* Tail light */}
      <rect x="345" y="135" width="10" height="18" rx="3" fill={PAINT.taillight} stroke={PAINT.outline} />
    </g>
  );
}
