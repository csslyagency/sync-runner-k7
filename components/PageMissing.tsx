import { PageNotice } from "./PageNotice";

export function PageMissing() {
  return (
    <PageNotice
      icon="search"
      title="There's nothing at this address"
      actions={
        // a full load: which first page is yours is decided by the server
        <a className="btn btn-primary" href="/">
          Go to the first page
        </a>
      }
    >
      <p>It may have been removed, or it belongs to another workspace or account than the one that&apos;s open.</p>
    </PageNotice>
  );
}
