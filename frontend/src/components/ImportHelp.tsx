import { TermHelp } from "./TermHelp";
import type { ReactNode } from "react";

export function RequirementsTable({ title, fields, action }: {
  title: string;
  fields: readonly (readonly string[])[];
  action?: ReactNode;
}) {
  return (
    <section className="sc-help-requirements">
      <div className="sc-help-section-header">
        <h3><TermHelp term={title}/></h3>
        {action}
      </div>
      <div className="sc-reference-table">
        <table aria-label={title}>
          <thead><tr><th scope="col">Column</th><th scope="col">Use</th><th scope="col">Notes</th></tr></thead>
          <tbody>
            {fields.map(([column, use, note]) => (
              <tr key={column}>
                <th scope="row"><TermHelp term={column}/></th>
                <td>{use}</td>
                <td>{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Example = { value: string; label: string; description: string };

export function ExamplePicker({ options, value, onChange, onLoad, disabled, busy, message, children }: {
  options: readonly Example[]; value: string; onChange: (value: string) => void;
  onLoad: () => void; disabled: boolean; busy?: boolean; message?: string; children?: ReactNode;
}) {
  return <section>
    <h3>Example Datasets</h3>
    <div className="sc-help-example-controls">
      <div className="sc-help-select">
        <select aria-label="Example dataset" value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <button type="button" disabled={disabled} onClick={onLoad}>{busy ? "Opening Example…" : "Load selected example"}</button>
    </div>
    <p>{message || options.find(option => option.value === value)?.description}</p>
    {children}
  </section>;
}
