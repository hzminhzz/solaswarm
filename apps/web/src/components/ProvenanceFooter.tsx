import { formatFutureTime, formatRelativeTime } from "@/lib/api";
import {
  COINGECKO_ATTRIBUTION,
  SOLASWARM_DISCLAIMER,
  type ProvenanceMeta,
} from "@/lib/types";

function OriginStatus({ provenance }: { provenance: ProvenanceMeta }) {
  if (provenance.dataOrigin === "live") {
    return (
      <span className="text-long">
        <span className="status-dot status-dot-good" aria-hidden="true" />
        Live data
      </span>
    );
  }
  if (provenance.dataOrigin === "mixed") {
    return (
      <span className="text-cyan">
        <span className="status-dot status-dot-cyan" aria-hidden="true" />
        Mixed: {provenance.liveCount ?? 0} live · {provenance.seedCount ?? 0} seed
      </span>
    );
  }
  if (provenance.dataOrigin === "seed") {
    return (
      <span className="text-amber">
        <span className="status-dot status-dot-warn" aria-hidden="true" />
        Seed baseline
      </span>
    );
  }
  return null;
}

export function ProvenanceFooter({
  provenance,
}: {
  provenance?: ProvenanceMeta;
}) {
  return (
    <footer className="provenance-footer">
      <div className="provenance-footer-inner">
        <div className="provenance-row">
          <div className="meta-strip">
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan"
            >
              {COINGECKO_ATTRIBUTION}
            </a>
            <span className="mono">Formally verified by Vibestack (Quint + Dafny)</span>
          </div>

          {provenance ? (
            <div className="meta-strip mono">
              <OriginStatus provenance={provenance} />
              <span>Source: {provenance.source}</span>
              <span>Window: {provenance.intervalLabel}</span>
              <span>
                Rows: {provenance.rowsShown}/{provenance.rowsAvailable}
              </span>
              <span>Updated {formatRelativeTime(provenance.updatedAt)}</span>
              {provenance.nextRefreshAt ? (
                <span>Next sync {formatFutureTime(provenance.nextRefreshAt)}</span>
              ) : null}
            </div>
          ) : null}
        </div>

        <p className="provenance-disclaimer">{SOLASWARM_DISCLAIMER}</p>
      </div>
    </footer>
  );
}
