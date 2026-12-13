import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { Camera, CameraOff, Check, ScanLine } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch, jsonBody } from "../../lib/api.js";

type Verification = { status: "VALID" | "ALREADY_USED" | "CANCELLED" | "REFUNDED" | "INVALID"; reference?: string; event?: string; venue?: string; city?: string; startsAt?: string; timezone?: string; ticketType?: string };

export function TicketCheckInPanel() {
  const [token, setToken] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const mutation = useMutation({ mutationFn: (value: string) => apiFetch<{ data: Verification }>("/admin/verify-ticket", { method: "POST", body: jsonBody({ token: value }) }) });

  useEffect(() => {
    if (!cameraOn || !video.current) return;
    const reader = new BrowserMultiFormatReader();
    let active = true;
    let controls: IScannerControls | undefined;
    void reader.decodeFromVideoDevice(undefined, video.current, (result, _error, currentControls) => {
      controls = currentControls;
      if (!result) return;
      const scanned = result.getText().replace(/^TICKORA:/, "").trim();
      if (scanned) { setToken(scanned); setCameraOn(false); controls?.stop(); }
    }).then((value) => { controls = value; if (!active) value.stop(); }).catch((error: unknown) => {
      setCameraError(error instanceof Error ? error.message : "Could not start the camera. Enter a ticket token manually.");
      setCameraOn(false);
    });
    return () => { active = false; controls?.stop(); };
  }, [cameraOn]);

  const result = mutation.data?.data;
  return <section className="panel checkin-panel">
    <div className="panel-title-row"><div><h2>Ticket check-in</h2><p>Scan a demo QR or enter its ticket token to validate it against the database.</p></div><ScanLine size={20} color="#aa6b38" /></div>
    <div className="checkin-disclaimer">Admin access required. A valid ticket can be checked in once.</div>
    {cameraOn && <div className="scanner-frame"><video ref={video} muted playsInline aria-label="Camera QR scanner" /><span className="scanner-guide" /></div>}
    {cameraError && <p className="form-alert" role="alert">{cameraError}</p>}
    <form className="checkin-form" onSubmit={(event) => { event.preventDefault(); if (token.trim()) mutation.mutate(token.trim()); }}>
      <label className="sr-only" htmlFor="ticket-token">Ticket verification token</label><input id="ticket-token" className="ticket-token-input" value={token} onChange={(event) => { setToken(event.target.value); mutation.reset(); }} placeholder="Paste or scan the ticket token" autoComplete="off" />
      <button className="button button-primary" type="submit" disabled={!token.trim() || mutation.isPending}>{mutation.isPending ? "Checking…" : "Verify and check in"}</button>
      <button className="button button-quiet" type="button" onClick={() => { setCameraError(""); setCameraOn(!cameraOn); }}><Camera size={15} /> {cameraOn ? "Stop camera" : "Scan QR"}</button>
    </form>
    {mutation.isError && <p className="form-alert" role="alert">{mutation.error.message}</p>}
    {result && <div className={`verification-result result-${result.status.toLowerCase()}`} role="status">
      <strong>{result.status === "VALID" ? <><Check size={17} /> Valid · ticket checked in</> : result.status === "ALREADY_USED" ? "Already used" : result.status === "INVALID" ? "Invalid ticket" : result.status === "REFUNDED" ? "Ticket refunded" : "Ticket cancelled"}</strong>
      {result.event && <span>{result.event} · {result.ticketType}</span>}{result.venue && <span>{result.venue}, {result.city}</span>}{result.startsAt && <span>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: result.timezone }).format(new Date(result.startsAt))}</span>}{result.reference && <small>Booking {result.reference.slice(0, 8).toUpperCase()}</small>}
    </div>}
    {!cameraOn && !cameraError && <p className="checkin-camera-note"><CameraOff size={13} /> Camera permission is requested only when you start scanning; manual verification is always available.</p>}
  </section>;
}
