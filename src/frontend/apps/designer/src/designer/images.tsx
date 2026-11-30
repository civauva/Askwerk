// SPDX-License-Identifier: AGPL-3.0-only
// Images in the designer (AWK-17 step 4b): one place that uploads and names image addresses, and one file button.
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { checkImage, imageAccept, uploadChecked, type UploadProblem } from "./uploads";

export interface ImageTools {
  /** Stores an image and gives its id. */
  upload: (file: File) => Promise<string>;
  /** Where the designer shows a stored image; a width asks for a smaller copy. */
  url: (assetId: string, width?: number) => string;
  /** Why an upload was not used, in the designer's language (AWK-100). */
  problem?: (problem: UploadProblem) => string;
}

export const Images = createContext<ImageTools>({ upload: () => Promise.reject(new Error("No image upload here.")), url: (assetId) => assetId });

export const useImages = () => useContext(Images);

type ImageButtonProps = {
  label: ReactNode;
  fileLabel: string;
  onImage: (assetId: string) => void;
  className?: string;
  title?: string;
  /** Where a refused upload is told; next to the button when not given (AWK-100). */
  onProblem?: (message: string | null) => void;
};

/**
 * A visible button that opens the file chooser; the hidden input carries the accessible file label. A file that is
 * not used is said so (AWK-100): wrong type, too large, or not stored.
 */
export function ImageButton({ label, fileLabel, onImage, className = "designer-button designer-button--quiet", title, onProblem }: ImageButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, problem: say = (problem) => problem } = useImages();
  const [message, setMessage] = useState<string | null>(null);
  const tell = (shown: string | null) => (onProblem === undefined ? setMessage(shown) : onProblem(shown));

  return (
    <>
      <button
        type="button"
        className={className}
        title={title}
        aria-label={title}
        onClick={(event) => {
          event.stopPropagation();
          input.current?.click();
        }}
      >
        {label}
      </button>
      <input
        ref={input}
        type="file"
        className="designer-visually-hidden"
        aria-label={fileLabel}
        accept={imageAccept}
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";

          if (file !== undefined) {
            tell(null);
            void uploadChecked(file, checkImage, upload).then((result) => ("id" in result ? onImage(result.id) : tell(say(result.problem))));
          }
        }}
      />
      {message !== null && (
        <span className="designer-upload-error" role="alert">
          {message}
        </span>
      )}
    </>
  );
}
