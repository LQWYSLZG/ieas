import {useEffect,useMemo,useRef,useState} from "react";
import {workbookBytes,type Row} from "./workbook";
export function Table({
  title,
  rows,
  choose,
  compact = false,
}: {
  compact?: boolean;
  title: string;
  rows: Row[];
  choose?: (s: string) => void;
}) {
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    url = useRef("");
  useEffect(
    () => () => {
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );
  const filtered = useMemo(
    () =>
      rows.filter((r) =>
        Object.values(r).some((v) =>
          String(v ?? "")
            .toLowerCase()
            .includes(query.toLowerCase()),
        ),
      ),
    [query, rows],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 20)),
    current = Math.min(page, pages - 1),
    keys = Object.keys(rows[0] ?? {});
  return (
    <section className={compact ? "sc-quality-table" : "sc-panel"}>
      <div className="sc-bar">
        <h2>{title}</h2>
        {filtered.length > 0 && (
          <a
            download={title + ".xlsx"}
            href="#"
            onClick={(e) => {
              if (url.current) URL.revokeObjectURL(url.current);
              url.current = URL.createObjectURL(
                new Blob([workbookBytes(filtered)], {
                  type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                }),
              );
              e.currentTarget.href = url.current;
            }}
          >
            Export Excel
          </a>
        )}
      </div>
      {(!compact || rows.length > 20) && <label>
        Filter results
        <input
          value={query}
          placeholder="Item, customer, or status"
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </label>}
      <div className="sc-scroll">
        <table>
          <thead>
            <tr>
              {keys.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(current * 20, current * 20 + 20).map((r, i) => (
              <tr key={i}>
                {keys.map((k, j) => (
                  <td key={k}>
                    {choose && j === 0 ? (
                      <button
                        className="sc-item"
                        onClick={() => choose(String(r[k]))}
                      >
                        {r[k]}
                      </button>
                    ) : typeof r[k] === "number" ? (
                      r[k].toLocaleString("en-US", { maximumFractionDigits: 3 })
                    ) : (
                      (r[k] ?? "—")
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(!compact || pages > 1) && <div className="sc-pager">
        <span>
          {filtered.length} rows · Page {current + 1} of {pages}
        </span>
        <button disabled={!current} onClick={() => setPage(current - 1)}>
          Previous
        </button>
        <button
          disabled={current + 1 >= pages}
          onClick={() => setPage(current + 1)}
        >
          Next
        </button>
      </div>}
    </section>
  );
}
