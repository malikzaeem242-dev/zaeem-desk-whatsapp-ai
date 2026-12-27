import {
  getListWhatsappConversationsQueryKey,
  useListWhatsappConversations,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { format } from "date-fns";
import { Input } from "@/components/ui/input";
import { Search, MessageSquare } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export default function Conversations() {
  const { data: conversations, isLoading } = useListWhatsappConversations({
    query: {
      queryKey: getListWhatsappConversationsQueryKey(),
      refetchInterval: 10000,
    },
  });
  const [search, setSearch] = useState("");

  const filtered = conversations?.filter(c => 
    c.phoneNumber.includes(search) || 
    c.contactName?.toLowerCase().includes(search.toLowerCase()) ||
    c.lastMessage?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex flex-col h-full h-[100dvh]">
      <div className="p-6 md:p-10 pb-6 border-b shrink-0 bg-background z-10 sticky top-0">
        <div className="max-w-5xl mx-auto w-full">
          <h1 className="text-3xl font-bold tracking-tight mb-6">Conversations</h1>
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Search conversations..." 
              className="pl-9 bg-card shadow-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>
      
      <div className="flex-1 overflow-auto p-6 md:p-10 pt-6 bg-muted/20">
        <div className="max-w-5xl mx-auto w-full space-y-3">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-4 border rounded-xl bg-card shadow-sm">
                <Skeleton className="w-12 h-12 rounded-full shrink-0" />
                <div className="space-y-2 flex-1">
                  <Skeleton className="w-48 h-5" />
                  <Skeleton className="w-full h-4" />
                </div>
              </div>
            ))
          ) : filtered?.length === 0 ? (
            <div className="text-center p-12 border rounded-xl border-dashed bg-card mt-8">
              <MessageSquare className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
              <p className="text-muted-foreground font-medium">No conversations found.</p>
              {search && <p className="text-sm text-muted-foreground/70 mt-1">Try changing your search terms.</p>}
            </div>
          ) : (
            filtered?.map(conv => (
              <Link key={conv.id} href={`/conversations/${conv.id}`} className="flex items-center gap-4 p-4 border rounded-xl hover:border-primary/50 hover:shadow-md transition-all block bg-card group cursor-pointer">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary text-lg font-medium shrink-0 group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                  {(conv.contactName?.[0] || conv.phoneNumber[0]).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold truncate text-lg group-hover:text-primary transition-colors">{conv.contactName || conv.phoneNumber}</span>
                    <span className="text-xs text-muted-foreground whitespace-nowrap shrink-0 ml-4 font-medium">
                      {format(new Date(conv.lastMessageAt), "MMM d, h:mm a")}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground truncate">{conv.lastMessage || "No messages"}</p>
                </div>
              </Link>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
