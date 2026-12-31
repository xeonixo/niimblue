import { ExportedLabelTemplateSchema, type ExportedLabelTemplate } from "$/types";
import { FileUtils } from "$/utils/file_utils";
import { LocalStoragePersistence } from "$/utils/persistence";

/** Build-time choice. There is deliberately no fallback to browser storage if the server fails. */
export const usesLabelServer = import.meta.env.VITE_LABEL_SERVER === "true";

const WriteSchema = ExportedLabelTemplateSchema.omit({ id: true });

const request = async (method: string, path: string, body?: unknown): Promise<Response> => {
  let response: Response;

  try {
    response = await fetch(`${import.meta.env.BASE_URL}api/labels${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new Error(`Label server is unreachable (${e})`);
  }

  if (!response.ok) {
    const details = await response
      .json()
      .then((data) => data.error)
      .catch(() => undefined);
    throw new Error(`Label server error ${response.status}: ${details ?? response.statusText}`);
  }

  return response;
};

const readJson = async (response: Response) => {
  try {
    return await response.json();
  } catch {
    throw new Error("Label server sent an invalid response");
  }
};

export async function load(): Promise<ExportedLabelTemplate[]> {
  if (!usesLabelServer) {
    return LocalStoragePersistence.loadLabels();
  }

  const data = await readJson(await request("GET", ""));

  if (!Array.isArray(data)) {
    throw new Error("Label server sent an invalid response");
  }

  return data.flatMap((item) => {
    const parsed = ExportedLabelTemplateSchema.required({ id: true }).safeParse(item);

    if (!parsed.success) {
      console.error(parsed.error);
      return [];
    }

    return [parsed.data];
  });
}

/** Returns the id of the stored label */
export async function add(label: ExportedLabelTemplate): Promise<string> {
  const parsed = WriteSchema.parse(label);
  parsed.timestamp ??= FileUtils.timestamp();

  if (!usesLabelServer) {
    return LocalStoragePersistence.addLabel(parsed);
  }

  const { id } = await readJson(await request("POST", "", parsed));

  if (typeof id !== "string") {
    throw new Error("Label server sent an invalid response");
  }

  return id;
}

export async function replace(id: string, label: ExportedLabelTemplate): Promise<void> {
  if (!usesLabelServer) {
    LocalStoragePersistence.replaceLabel(id, label);
    return;
  }

  await request("PUT", `/${encodeURIComponent(id)}`, WriteSchema.parse(label));
}

export async function remove(id: string): Promise<void> {
  if (!usesLabelServer) {
    LocalStoragePersistence.removeLabel(id);
    return;
  }

  await request("DELETE", `/${encodeURIComponent(id)}`);
}
