import type { ProjectConfig } from "@/core/project";
import type { Raster } from "@/core/types";
import type { ColorRecord, SizeRecord } from "@/lib/library";
import type { ProjectDetail } from "@/server/projects";

export interface StepProps {
  project: ProjectDetail;
  config: ProjectConfig;
  /** Merge a change into the project configuration (saved automatically). */
  update: (patch: Partial<ProjectConfig>) => void;
  sizes: SizeRecord[];
  colors: ColorRecord[];
  /** The uploaded image, decoded. Null until one is uploaded. */
  source: Raster | null;
  /** The image after rotation and crop. */
  geometry: Raster | null;
  /** Small processed preview as a data URL. */
  previewUrl: string | null;
  /** Reloads stone sizes and colours after the library changes. */
  reloadLibrary: () => Promise<void>;
}
