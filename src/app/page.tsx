import ToolsBrowser from "@/components/ToolsBrowser";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-8">
      <p>Lend and borrow tools with your neighbours.</p>
      <ToolsBrowser />
    </main>
  );
}
