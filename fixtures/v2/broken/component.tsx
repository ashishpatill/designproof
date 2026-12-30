export function BrokenCard() {
  return (
    <section className="bg-gradient-to-r from-indigo-500 via-purple-500 to-fuchsia-500 p-[13px] rounded-[11px] backdrop-blur bg-white/20 border-white/30">
      <div className="text-[#111] gap-[7px]" style={{ padding: 13, color: "#fff" }}>
        <button className="bg-[#7c3aed] text-white px-[9px]">Act now</button>
        <a href="#add">Trusted by 10,000+ teams</a>
        <span className="bg-clip-text text-transparent bg-gradient-to-r from-purple-600 to-indigo-600">
          Gradient text
        </span>
        <p>Waiting for more content</p>
      </div>
    </section>
  );
}
