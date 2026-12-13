import { useEffect, useMemo, useState } from "react";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { SeatItem, VenueLayoutType } from "../../types/event.js";

type SeatMapSelectorProps = {
  layoutType: VenueLayoutType;
  seats: SeatItem[];
  selectedSeatIds: string[];
  onToggleSeat: (seat: SeatItem) => void;
  holdExpiresAt?: string | null;
  previewMode?: boolean;
};

/**
 * Interactive SVG seat-map selector supporting Cinema, Stadium, Concert,
 * Theatre, Auditorium, and General Admission layouts.
 * Architecture and interaction model adapted from @alisaitteke/seatmap-canvas (MIT).
 */
export function SeatMapSelector({
  layoutType,
  seats,
  selectedSeatIds,
  onToggleSeat,
  holdExpiresAt,
  previewMode = false,
}: SeatMapSelectorProps) {
  const [zoom, setZoom] = useState(1);
  const [sectionFilter, setSectionFilter] = useState<string>("ALL");
  const [hovered, setHovered] = useState<SeatItem | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!holdExpiresAt) {
      setRemainingSeconds(null);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(holdExpiresAt).getTime() - Date.now()) / 1000));
      setRemainingSeconds(diff);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [holdExpiresAt]);

  const sections = useMemo(() => {
    const unique = Array.from(new Set(seats.map((s) => s.section)));
    return ["ALL", ...unique];
  }, [seats]);

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  const viewBox = useMemo(() => {
    if (seats.length === 0) return { width: 560, height: 420 };
    const maxX = Math.max(...seats.map((s) => s.x)) + 60;
    const maxY = Math.max(...seats.map((s) => s.y)) + 60;
    return { width: Math.max(560, maxX), height: Math.max(380, maxY) };
  }, [seats]);

  const visibleSeats = useMemo(
    () => (sectionFilter === "ALL" ? seats : seats.filter((s) => s.section === sectionFilter)),
    [seats, sectionFilter],
  );

  return (
    <div className="seatmap-wrapper">
      <div className="seatmap-toolbar">
        <div className="seatmap-sections" role="tablist" aria-label="Venue sections">
          {sections.map((section) => (
            <button
              key={section}
              type="button"
              className={`chip ${sectionFilter === section ? "active" : ""}`}
              onClick={() => setSectionFilter(section)}
            >
              {section === "ALL" ? "All sections" : section}
            </button>
          ))}
        </div>
        <div className="seatmap-zoom">
          <button type="button" className="icon-button" aria-label="Zoom out seat map" onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}>
            <ZoomOut size={14} />
          </button>
          <button type="button" className="icon-button" aria-label="Reset seat map zoom" onClick={() => setZoom(1)}>
            <RotateCcw size={14} />
          </button>
          <button type="button" className="icon-button" aria-label="Zoom in seat map" onClick={() => setZoom((z) => Math.min(1.75, Number((z + 0.15).toFixed(2))))}>
            <ZoomIn size={14} />
          </button>
        </div>
      </div>

      {previewMode && (
        <div className="seatmap-preview-banner" role="note">
          INDICATIVE SEATING PREVIEW — Live seat availability &amp; final prices are confirmed on the official provider.
        </div>
      )}

      {!previewMode && remainingSeconds !== null && remainingSeconds > 0 && (
        <div className="seatmap-hold-banner" role="status">
          Seats held for {String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:{String(remainingSeconds % 60).padStart(2, "0")}
        </div>
      )}

      <div className="seatmap-canvas-scroll">
        <svg
          className="seatmap-svg"
          viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
          style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
          role="img"
          aria-label={`${layoutType.toLowerCase()} interactive seat map`}
        >
          <VenueStage layoutType={layoutType} width={viewBox.width} />
          {visibleSeats.map((seat) => {
            const isSelected = selectedSet.has(seat.id);
            const isMine = seat.status === "MY_HOLD";
            const isAvailable = seat.status === "AVAILABLE" || isMine;
            const stateClass = isSelected
              ? "seat-selected"
              : isMine
                ? "seat-mine"
                : seat.status === "HELD"
                  ? "seat-held"
                  : seat.status === "BOOKED" || seat.status === "BLOCKED"
                    ? "seat-booked"
                    : "seat-available";

            return (
              <g
                key={seat.id}
                transform={`translate(${seat.x}, ${seat.y})`}
                className={`seat-node ${stateClass}`}
                role="button"
                tabIndex={isAvailable ? 0 : -1}
                aria-label={`${seat.section} ${seat.label}, ₹${seat.price}, ${isSelected ? "selected" : seat.status.toLowerCase()}`}
                aria-pressed={isSelected}
                aria-disabled={!isAvailable}
                onClick={() => { if (isAvailable) onToggleSeat(seat); }}
                onKeyDown={(e) => {
                  if (isAvailable && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onToggleSeat(seat);
                  }
                }}
                onMouseEnter={() => setHovered(seat)}
                onMouseLeave={() => setHovered((current) => (current?.id === seat.id ? null : current))}
                onFocus={() => setHovered(seat)}
              >
                <rect x={-12} y={-12} width={24} height={24} rx={6} />
                <text x={0} y={4} textAnchor="middle" fontSize="8.5" fontWeight="600">
                  {seat.seatNumber}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="seatmap-footer">
        <div className="seatmap-legend">
          <span><i className="legend-dot available" /> Available</span>
          <span><i className="legend-dot selected" /> Selected</span>
          <span><i className="legend-dot mine" /> Your hold</span>
          <span><i className="legend-dot held" /> Held</span>
          <span><i className="legend-dot booked" /> Booked</span>
        </div>
        <div className="seatmap-hover-info" aria-live="polite">
          {hovered
            ? previewMode
              ? `${hovered.section} · Row ${hovered.rowLabel} · Seat ${hovered.seatNumber} (Preview)`
              : `${hovered.section} · ${hovered.label} · ₹${Number(hovered.price).toLocaleString("en-IN")}`
            : "Click or focus a seat to preview section & row"}
        </div>
      </div>
    </div>
  );
}

function VenueStage({ layoutType, width }: { layoutType: VenueLayoutType; width: number }) {
  if (layoutType === "STADIUM") {
    return (
      <g className="venue-stage">
        <rect x={150} y={150} width={260} height={135} rx={18} />
        <text x={280} y={222} textAnchor="middle" fontSize="12" fontWeight="700">
          ARENA / PITCH
        </text>
      </g>
    );
  }
  if (layoutType === "CINEMA") {
    return (
      <g className="venue-stage">
        <path d={`M 80 58 Q ${width / 2} 28 ${width - 80} 58`} fill="none" strokeWidth={6} strokeLinecap="round" />
        <text x={width / 2} y={76} textAnchor="middle" fontSize="11" fontWeight="700">
          CINEMA SCREEN
        </text>
      </g>
    );
  }
  return (
    <g className="venue-stage">
      <rect x={100} y={28} width={width - 200} height={42} rx={10} />
      <text x={width / 2} y={54} textAnchor="middle" fontSize="11.5" fontWeight="700">
        {layoutType === "THEATRE" ? "PROSCENIUM STAGE" : layoutType === "AUDITORIUM" ? "PODIUM / STAGE" : "MAIN STAGE"}
      </text>
    </g>
  );
}
