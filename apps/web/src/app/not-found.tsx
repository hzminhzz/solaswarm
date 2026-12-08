import Link from "next/link";
import { ProvenanceFooter } from "@/components/ProvenanceFooter";

export default function NotFound() {
  return (
    <>
      <section className="empty-state" style={{ marginTop: 32 }}>
        <h1 className="hero-title">Signal endpoint not found</h1>
        <p
          className="caption"
          style={{ maxWidth: 460, margin: "4px 0 12px" }}
        >
          Error 404. The requested terminal route does not exist. Return to the
          live overview or run an on-demand Solana wallet diagnostic.
        </p>
        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            justifyContent: "center",
          }}
        >
          <Link href="/" className="btn btn-primary">
            Back to overview
          </Link>
          <Link href="/diagnose" className="btn">
            Diagnose a wallet
          </Link>
        </div>
      </section>
      <ProvenanceFooter />
    </>
  );
}
