"use client";

import {
  useId,
  useRef,
  useState,
} from "react";

import {
  AlertCircle,
  ArrowUp,
  ArrowDown,
  Plus,
  Pencil,
  Trash2,
} from "lucide-react";

import {
  type MaintenanceChecklistItem,
} from "./demoData";

import {
  newMaintenanceId,
} from "./maintenanceCatalog";

import {
  card,
  primary,
  secondary,
  danger,
  badge,
  Dialog,
  ErrorMessage,
} from "./MaintenanceCommon";

export type ChecklistEditorProps = {
  items: MaintenanceChecklistItem[];

  onChange: (
    items: MaintenanceChecklistItem[]
  ) => void;

  disabled?: boolean;

  validationError?: string;
};

const baseInput =
  "block w-full rounded-md border bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition-colors disabled:bg-slate-100";

function getInputClass(error?: string) {
  return `${baseInput} ${
    error
      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
      : "border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
  }`;
}

export function ChecklistEditor({
  items,
  onChange,
  disabled = false,
  validationError = "",
}: ChecklistEditorProps) {
  const checklistErrorId = useId();

  const checklistTitleId = useId();

  const nameInputId = useId();

  const nameErrorId = useId();

  const nameInputRef =
    useRef<HTMLTextAreaElement>(null);

  const [editing, setEditing] =
    useState<MaintenanceChecklistItem | null>(
      null
    );

  const [isNew, setIsNew] =
    useState(false);

  const [deleteId, setDeleteId] =
    useState<string | null>(null);

  const [error, setError] =
    useState("");

  const [nameError, setNameError] =
    useState("");

  function openNew() {
    if (
      disabled ||
      items.length >= 100
    ) {
      return;
    }

    setError("");

    setNameError("");

    setIsNew(true);

    setEditing({
      id: newMaintenanceId("item"),

      name: "",

      required: true,

      measurementRequired: false,
    });
  }

  function openEdit(
    item: MaintenanceChecklistItem
  ) {
    if (disabled) {
      return;
    }

    setError("");

    setNameError("");

    setIsNew(false);

    setEditing({
      ...item,
    });
  }

  function closeEditor() {
    setEditing(null);

    setError("");

    setNameError("");
  }

  function validateName(value: string) {
    const name = value.trim();

    if (!name) {
      return "Vui lòng nhập nội dung hạng mục.";
    }

    if (name.length > 500) {
      return "Nội dung hạng mục không được vượt quá 500 ký tự.";
    }

    return "";
  }

  function updateName(value: string) {
    if (!editing || disabled) {
      return;
    }

    setEditing({
      ...editing,

      name: value,
    });

    setError("");

    if (nameError) {
      setNameError(
        validateName(value)
      );
    }
  }

  function showNameError(message: string) {
    setNameError(message);

    requestAnimationFrame(() => {
      nameInputRef.current?.focus({
        preventScroll: true,
      });

      nameInputRef.current?.scrollIntoView({
        behavior: "auto",
        block: "nearest",
        inline: "nearest",
      });
    });
  }

  function saveItem() {
    if (!editing || disabled) {
      return;
    }

    setError("");

    const validationMessage =
      validateName(editing.name);

    if (validationMessage) {
      showNameError(validationMessage);

      return;
    }

    if (
      isNew &&
      items.length >= 100
    ) {
      setError(
        "Chỉ được thêm tối đa 100 hạng mục."
      );

      return;
    }

    const updated: MaintenanceChecklistItem = {
      ...editing,

      name: editing.name.trim(),

      required: Boolean(editing.required),

      measurementRequired: Boolean(
        editing.measurementRequired
      ),
    };

    const nextItems = isNew
      ? [...items, updated]
      : items.map((item) =>
          item.id === updated.id
            ? updated
            : item
        );

    onChange(nextItems);

    closeEditor();
  }

  function move(
    index: number,
    direction: number
  ) {
    if (disabled) {
      return;
    }

    const target = index + direction;

    if (
      index < 0 ||
      index >= items.length ||
      target < 0 ||
      target >= items.length
    ) {
      return;
    }

    const next = [...items];

    [next[index], next[target]] = [
      next[target],
      next[index],
    ];

    onChange(next);
  }

  function confirmDelete() {
    if (!deleteId || disabled) {
      return;
    }

    onChange(
      items.filter(
        (item) => item.id !== deleteId
      )
    );

    setDeleteId(null);
  }

  return (
    <>
      <section
        tabIndex={-1}
        aria-labelledby={checklistTitleId}
        aria-invalid={Boolean(validationError)}
        aria-describedby={
          validationError
            ? checklistErrorId
            : undefined
        }
        className={`${card} space-y-4 outline-none ${
          validationError
            ? "!border-red-500 ring-1 ring-red-100"
            : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id={checklistTitleId}
            className="font-semibold text-slate-900"
          >
            Hạng mục bảo trì{" "}

            <span className="text-red-500">
              *
            </span>
          </h2>

          {!disabled && (
            <button
              type="button"
              onClick={openNew}
              disabled={items.length >= 100}
              className={secondary}
            >
              <Plus size={16} />

              Thêm hạng mục
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div
            className={`rounded-lg border border-dashed p-8 text-center text-sm ${
              validationError
                ? "border-red-300 bg-red-50/30 text-red-600"
                : "border-slate-300 text-slate-500"
            }`}
          >
            Chưa có hạng mục bảo trì.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item, index) => (
              <div
                key={item.id}
                className="flex flex-wrap items-start gap-3 py-3"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded bg-blue-50 text-xs font-medium text-blue-700">
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm text-slate-800">
                    {item.name}
                  </p>

                  <div className="mt-2 flex flex-wrap gap-2">
                    <span
                      className={
                        item.required
                          ? `${badge} bg-amber-50 text-amber-700`
                          : `${badge} bg-slate-100 text-slate-600`
                      }
                    >
                      {item.required
                        ? "Bắt buộc"
                        : "Không bắt buộc"}
                    </span>

                    {item.measurementRequired && (
                      <span className={`${badge} bg-blue-50 text-blue-700`}>
                        Yêu cầu chỉ số đo
                      </span>
                    )}
                  </div>
                </div>

                {!disabled && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        openEdit(item)
                      }
                      className="rounded p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                      title="Chỉnh sửa"
                      aria-label="Chỉnh sửa hạng mục"
                    >
                      <Pencil size={15} />
                    </button>

                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() =>
                        move(index, -1)
                      }
                      className="rounded p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      title="Di chuyển lên"
                      aria-label="Di chuyển hạng mục lên"
                    >
                      <ArrowUp size={15} />
                    </button>

                    <button
                      type="button"
                      disabled={
                        index === items.length - 1
                      }
                      onClick={() =>
                        move(index, 1)
                      }
                      className="rounded p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      title="Di chuyển xuống"
                      aria-label="Di chuyển hạng mục xuống"
                    >
                      <ArrowDown size={15} />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteId(item.id)
                      }
                      className="rounded p-2 text-red-500 hover:bg-red-50"
                      title="Xóa"
                      aria-label="Xóa hạng mục"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {validationError && (
          <p
            id={checklistErrorId}
            role="alert"
            className="flex items-start gap-1.5 text-xs leading-5 text-red-600"
          >
            <AlertCircle
              size={14}
              className="mt-0.5 shrink-0"
            />

            <span>{validationError}</span>
          </p>
        )}

        {items.length >= 100 && (
          <p className="text-xs text-amber-700">
            Đã đạt số lượng tối đa 100 hạng mục.
          </p>
        )}
      </section>

      {editing && (
        <Dialog
          title={
            isNew
              ? "Thêm hạng mục"
              : "Chỉnh sửa hạng mục"
          }
          onClose={closeEditor}
        >
          <div className="space-y-4">
            <div>
              <label
                htmlFor={nameInputId}
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Nội dung hạng mục{" "}

                <span className="text-red-500">
                  *
                </span>
              </label>

              <textarea
                ref={nameInputRef}
                id={nameInputId}
                className={`${getInputClass(
                  nameError
                )} resize-y`}
                rows={4}
                maxLength={500}
                required
                disabled={disabled}
                value={editing.name}
                aria-invalid={Boolean(
                  nameError
                )}
                aria-describedby={
                  nameError
                    ? nameErrorId
                    : undefined
                }
                onChange={(event) =>
                  updateName(event.target.value)
                }
                placeholder="Nhập nội dung hạng mục..."
              />

              <div className="mt-1.5 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {nameError && (
                    <p
                      id={nameErrorId}
                      role="alert"
                      className="flex items-start gap-1.5 text-xs leading-5 text-red-600"
                    >
                      <AlertCircle
                        size={14}
                        className="mt-0.5 shrink-0"
                      />

                      <span>{nameError}</span>
                    </p>
                  )}
                </div>

                <span className="shrink-0 text-xs text-slate-400">
                  {editing.name.length}/500
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                disabled={disabled}
                checked={editing.required}
                onChange={(event) =>
                  setEditing({
                    ...editing,

                    required:
                      event.target.checked,
                  })
                }
                className="h-4 w-4 accent-blue-600"
              />

              Hạng mục bắt buộc
            </label>

            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                disabled={disabled}
                checked={Boolean(
                  editing.measurementRequired
                )}
                onChange={(event) =>
                  setEditing({
                    ...editing,

                    measurementRequired:
                      event.target.checked,
                  })
                }
                className="h-4 w-4 accent-blue-600"
              />

              Yêu cầu ghi nhận chỉ số đo
            </label>

            <ErrorMessage message={error} />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeEditor}
                className={secondary}
              >
                Hủy
              </button>

              <button
                type="button"
                onClick={saveItem}
                className={primary}
                disabled={disabled}
              >
                {isNew
                  ? "Thêm hạng mục"
                  : "Lưu thay đổi"}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {deleteId && (
        <Dialog
          title="Xóa hạng mục"
          onClose={() => setDeleteId(null)}
        >
          <p className="text-sm text-slate-600">
            Bạn có chắc chắn muốn xóa hạng mục này?
          </p>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              className={secondary}
              onClick={() =>
                setDeleteId(null)
              }
            >
              Hủy
            </button>

            <button
              type="button"
              className={danger}
              disabled={disabled}
              onClick={confirmDelete}
            >
              Xác nhận xóa
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export default ChecklistEditor;