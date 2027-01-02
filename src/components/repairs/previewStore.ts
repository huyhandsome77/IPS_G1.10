import {
  createDemoRepairData,
  demoRepairActors,
  type RepairPreviewData,
  type RepairPreviewRole,
  type RepairTicket,
} from "./demoData";

const STORAGE_KEY = "ips-fr07-preview-v1";
const CHANGE_EVENT = "ips-fr07-preview-change";

export const repairPreviewEnabled =
  process.env.NODE_ENV !== "production";

export type RepairPreviewSession = {
  role: RepairPreviewRole;
  userId: string;
};

export type RepairPreviewState = RepairPreviewData & {
  session: RepairPreviewSession;
};

const defaultState: RepairPreviewState = {
  ...createDemoRepairData(),
  session: {
    role: "NVQLTS",
    userId: demoRepairActors.NVQLTS,
  },
};

const serverState: RepairPreviewState = {
  users: [],
  assets: [],
  tickets: [],
  session: {
    role: "NVQLTS",
    userId: "",
  },
};

let cachedRaw: string | null | undefined;
let cachedState = defaultState;

function canUsePreview(): boolean {
  return (
    repairPreviewEnabled &&
    typeof window !== "undefined"
  );
}

function ensurePreview() {
  if (!canUsePreview()) {
    throw new Error(
      "Chế độ kiểm thử sửa chữa không khả dụng."
    );
  }
}

function isPreviewState(
  value: unknown
): value is RepairPreviewState {
  if (!value || typeof value !== "object") {
    return false;
  }

  const data = value as Partial<RepairPreviewState>;

  return (
    Array.isArray(data.users) &&
    Array.isArray(data.assets) &&
    Array.isArray(data.tickets) &&
    !!data.session &&
    typeof data.session.userId === "string" &&
    ["NVQLTS", "NVKT", "NQL", "NPT"].includes(
      data.session.role
    )
  );
}

export function getRepairPreview(): RepairPreviewState {
  if (!canUsePreview()) {
    return serverState;
  }

  let raw: string | null;

  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return cachedState;
  }

  if (raw === cachedRaw) {
    return cachedState;
  }

  cachedRaw = raw;

  if (!raw) {
    cachedState = defaultState;
    return cachedState;
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    cachedState = isPreviewState(parsed)
      ? parsed
      : defaultState;
  } catch {
    cachedState = defaultState;
  }

  return cachedState;
}

export function getServerRepairPreview(): RepairPreviewState {
  return serverState;
}

function saveRepairPreview(
  next: RepairPreviewState
): RepairPreviewState {
  ensurePreview();

  const raw = JSON.stringify(next);

  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    throw new Error(
      "Không thể lưu dữ liệu kiểm thử. Vui lòng kiểm tra bộ nhớ trình duyệt."
    );
  }

  cachedRaw = raw;
  cachedState = next;

  window.dispatchEvent(
    new Event(CHANGE_EVENT)
  );

  return cachedState;
}

export function subscribeRepairPreview(
  listener: () => void
): () => void {
  if (!canUsePreview()) {
    return () => {};
  }

  function handleStorage(event: StorageEvent) {
    if (
      event.key === STORAGE_KEY ||
      event.key === null
    ) {
      listener();
    }
  }

  window.addEventListener(
    CHANGE_EVENT,
    listener
  );

  window.addEventListener(
    "storage",
    handleStorage
  );

  return () => {
    window.removeEventListener(
      CHANGE_EVENT,
      listener
    );

    window.removeEventListener(
      "storage",
      handleStorage
    );
  };
}

export function setRepairPreviewRole(
  role: RepairPreviewRole
) {
  const current = getRepairPreview();

  const user = current.users.find(
    (item) =>
      item.id === demoRepairActors[role] &&
      item.active &&
      item.role === role
  );

  if (!user) {
    throw new Error(
      "Tài khoản kiểm thử không khả dụng."
    );
  }

  saveRepairPreview({
    ...current,
    session: {
      role,
      userId: user.id,
    },
  });
}

export function setRepairPreviewUser(
  userId: string
) {
  const current = getRepairPreview();

  const user = current.users.find(
    (item) =>
      item.id === userId &&
      item.active
  );

  if (!user) {
    throw new Error(
      "Tài khoản kiểm thử không khả dụng."
    );
  }

  saveRepairPreview({
    ...current,
    session: {
      role: user.role,
      userId: user.id,
    },
  });
}

export function resetRepairPreview() {
  ensurePreview();

  const next: RepairPreviewState = {
    ...createDemoRepairData(),
    session: {
      role: "NVQLTS",
      userId: demoRepairActors.NVQLTS,
    },
  };

  return saveRepairPreview(next);
}

export function getRepairPreviewTicket(
  id: string
): RepairTicket | undefined {
  return getRepairPreview().tickets.find(
    (ticket) => ticket.id === id
  );
}

export function getNextRepairCode(
  tickets: RepairTicket[]
): string {
  const maxNumber = tickets.reduce(
    (max, ticket) => {
      const match =
        /^SC-(\d+)$/.exec(ticket.repairCode);

      if (!match) return max;

      const number = Number(match[1]);

      return Number.isSafeInteger(number)
        ? Math.max(max, number)
        : max;
    },
    0
  );

  return `SC-${String(maxNumber + 1).padStart(4, "0")}`;
}

export function createRepairPreviewId(
  prefix = "repair-demo"
): string {
  ensurePreview();

  return `${prefix}-${window.crypto.randomUUID()}`;
}

// Kiểm tra phiên bản và lưu đồng thời dữ liệu mô phỏng.
export function updateRepairPreview(
  updater: (
    current: RepairPreviewState
  ) => RepairPreviewState
): RepairPreviewState {
  ensurePreview();

  const current = structuredClone(
    getRepairPreview()
  );

  const next = updater(current);

  return saveRepairPreview(next);
}

export function assertRepairPreviewVersion(
  ticket: RepairTicket,
  expectedVersion: string
) {
  if (ticket.version !== expectedVersion) {
    throw new Error(
      "Phiếu sửa chữa đã được thay đổi. Vui lòng tải lại thông tin trước khi thao tác."
    );
  }
}

export function nextRepairPreviewVersion(
  version: string
): string {
  return (
    BigInt(version) + BigInt(1)
  ).toString();
}