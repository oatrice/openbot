import { defineMessages } from "../../message";

export const messages = defineMessages("attachment", {
  "attachment.error.fileOutsideWorkspace":
    "“{name}” is outside this agent’s folders. Add its folder in Agent Settings → Folders, then try again.",
  "attachment.openFile": "Open file",
  "attachment.preview": "Preview {name}",
  "attachment.error.linkAmbiguous":
    "More than one attachment in this chat is named \u201c{name}\u201d. Open the one you need from the chat.",
  "attachment.notFound": "File not found",
  "attachment.download": "Download {name}",
  "attachment.downloadProgress": "{received} of {total}",
  "attachment.stopDownload": "Stop download of {name}, {percent}%",
  "attachment.downloadFailed": "Download failed",
  "attachment.retryDownload": "Retry download of {name}",
  "attachment.open": "Open {name}",
  "attachment.loadMedia": "Play {name}",
  "attachment.previewUnavailable": "Preview is unavailable.",
  "attachment.error.preview": "Could not preview {name}. Try again.",
  "attachment.error.download": "Could not download attachments. Try again.",
  "attachment.error.open": "Could not open or save this attachment. Try again.",
  "attachment.error.openFile": "Could not open this file. Try again.",
  "attachment.error.fileFallback": "File",
  "attachment.error.fileNotFound": "“{name}” was not found at this path. It may have been moved or deleted.",
  "attachment.error.linkBesideOriginal":
    "This link is relative to the original file, and an attachment does not keep its folder. Ask the agent to send the linked file too, or open the original file from the agent's folder.",
  "attachment.error.previewFile": "Could not preview “{name}”. Try again.",
});
