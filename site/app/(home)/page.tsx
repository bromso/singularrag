import ui from "@/public/ui.png";
import Image from "next/image";
import Link from "next/link";

const gains = [
  {
    title: "A ranked map",
    text: "Code, documents and database schemas from one or several folders, ranked so the parts that matter come first.",
  },
  {
    title: "A knowledge graph with Journeys",
    text: "People, systems, concepts and processes, with each process shown as ordered steps and the code that implements them.",
  },
  {
    title: "Retrieval with provenance",
    text: "Every item names its file, its lines and the reason it ranked, so you can check it against the source.",
  },
];

export default function Page() {
  return (
    <div id="content" className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-6 py-16">
      <section className="flex flex-col gap-4">
        <h1 className="text-4xl font-semibold">singularrag</h1>
        <p className="max-w-2xl text-lg text-fd-muted-foreground">
          A local, model-optional tool for a person understanding a corpus.
        </p>
        <p className="flex flex-wrap gap-3">
          <Link href="/docs/get-started" className="rounded-md bg-fd-primary px-4 py-2 font-medium text-fd-primary-foreground">
            Get started
          </Link>
          <Link href="/docs" className="rounded-md border px-4 py-2 font-medium">
            How it is built
          </Link>
        </p>
      </section>

      <section aria-labelledby="gains">
        <h2 id="gains" className="sr-only">
          What you get
        </h2>
        <ul className="grid gap-6 md:grid-cols-3">
          {gains.map((gain) => (
            <li key={gain.title} className="flex flex-col gap-2 rounded-lg border p-4">
              <h3 className="font-medium">{gain.title}</h3>
              <p className="text-sm text-fd-muted-foreground">{gain.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <Image
        src={ui}
        alt="The singularrag UI after a query about how the index is stored: the files of its own repository sorted by score, each symbol marked served, cut or untouched, and a panel listing the reasons one symbol ranked first."
        className="rounded-lg border"
        priority
      />
    </div>
  );
}
