import { useToolSetting } from "../../platform/workspace/tool-settings";
import { TermHelp } from "../../components/TermHelp";
import {useEffect,useMemo,useRef,type ReactNode} from "react";
import {workbookBytes,type Row} from "./workbook";
export function Table({
  title,
  rows,
  choose,
  compact = false,
  controls, columns, review,
}: {
  compact?: boolean;
  controls?: ReactNode;
  columns?: string[];
  review?: (row:Row)=>void;
  title: string;
  rows: Row[];
  choose?: (s: string) => void;
}) {
  const [query, setQuery] = useToolSetting(["Table.query", title], "");
  const [page, setPage] = useToolSetting(["Table.page", title], 0);
  const url = useRef("");
  useEffect(
    () => () => {
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );
  const activeQuery = controls == null ? query.toLowerCase() : "";
  const filtered = useMemo(
    () =>
      !activeQuery ? rows : rows.filter((r) =>
        Object.values(r).some((v) =>
          String(v ?? "")
            .toLowerCase()
            .includes(activeQuery),
        ),
      ),
    [activeQuery, rows],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 20)),
    current = Math.min(page, pages - 1),
    keys = columns ?? Object.keys(rows[0] ?? {});
  return (
    <section className={compact ? "sc-quality-table" : "sc-panel"}>
      <div className="sc-bar">
        <h2><TermHelp term={title}/></h2>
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
      {controls ?? ((!compact || rows.length > 20) && <label>
        Filter results
        <input
          value={query}
          placeholder="Item, customer, or status"
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </label>)}
      <div className="sc-scroll" role="region" aria-label={title + " table"} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {keys.map((k) => (
                <th scope="col" key={k}><TermHelp term={k}/></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(current * 20, current * 20 + 20).map((r, i) => (
              <tr key={i}>
                {keys.map((k, j) => (
                  <td key={k}>
                    {(choose || review) && j === 0 ? (
                      <button
                        className="sc-item"
                        aria-haspopup={review?"dialog":undefined}
                        onClick={() => review ? review(r) : choose?.(String(r[k]))}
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
