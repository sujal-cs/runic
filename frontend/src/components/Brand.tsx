import { Link } from "react-router-dom";

export default function Brand() {
  return (
    <Link
      to="/"
      className="inline-flex items-center gap-2.5 font-heading text-[17px] font-bold tracking-tight text-ink"
    >
      <img
        className="size-7 shrink-0 rounded-lg shadow-soft"
        src="/favicon.svg"
        alt=""
        aria-hidden="true"
      />
      Runic
    </Link>
  );
}
