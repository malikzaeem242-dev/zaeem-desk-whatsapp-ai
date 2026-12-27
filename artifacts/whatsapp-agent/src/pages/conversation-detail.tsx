import { useGetWhatsappConversation, getGetWhatsappConversationQueryKey } from "@workspace/api-client-react";
import { useParams, Link } from "wouter";
import { format } from "date-fns";
import { ArrowLeft, User, Bot, AlertCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export default function ConversationDetail() {
  const params = useParams();
  // Using !params.id or parsing directly
  const id = params.id ? Number(params.id) : 0;
  
  const { data: conversation, isLoading, isError } = useGetWhatsappConversation(id, {
    query: { 
      enabled: !!id, 
      queryKey: getGetWhatsappConversationQueryKey(id),
      refetchInterval: 5000
    }
  });

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [conversation?.messages]);

  if (isLoading) {
    return (
      <div className="flex flex-col h-[100dvh] md:h-full">
        <div className="p-4 border-b flex items-center gap-4 bg-card">
          <Skeleton className="w-8 h-8 rounded-md shrink-0" />
          <Skeleton className="w-10 h-10 rounded-full shrink-0" />
          <Skeleton className="w-48 h-6" />
        </div>
        <div className="flex-1 p-6 space-y-4 bg-muted/20">
          <Skeleton className="w-[300px] h-16 rounded-2xl" />
          <Skeleton className="w-[250px] h-12 rounded-2xl ml-auto" />
          <Skeleton className="w-[320px] h-20 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (isError || !conversation) {
    return (
      <div className="flex flex-col h-[100dvh] md:h-full">
        <div className="p-4 border-b bg-card">
          <Link href="/conversations" className="inline-flex items-center text-sm font-medium hover:text-primary transition-colors">
            <ArrowLeft className="w-4 h-4 mr-2" /> Back
          </Link>
        </div>
        <div className="flex-1 flex items-center justify-center p-8 text-center bg-muted/20">
          <div className="max-w-md">
            <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
            <h2 className="text-xl font-semibold mb-2">Conversation not found</h2>
            <p className="text-muted-foreground mb-6">The conversation you are looking for does not exist or has been removed.</p>
            <Link href="/conversations" className="bg-primary text-primary-foreground px-4 py-2 rounded-md font-medium hover:bg-primary/90 transition-colors">
              Return to conversations
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[100dvh] md:h-full bg-[#f0f2f5] dark:bg-background/95">
      {/* Header */}
      <div className="p-3 md:p-4 bg-card border-b flex items-center gap-3 md:gap-4 sticky top-0 z-10 shadow-sm shrink-0">
        <Link href="/conversations" className="p-2 hover:bg-muted rounded-full transition-colors">
          <ArrowLeft className="w-5 h-5 text-muted-foreground" />
        </Link>
        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold shrink-0 shadow-sm border border-primary/20">
          {(conversation.contactName?.[0] || conversation.phoneNumber[0]).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="font-semibold text-base md:text-lg leading-tight truncate">{conversation.contactName || conversation.phoneNumber}</h2>
          <p className="text-xs text-muted-foreground truncate">
            {conversation.phoneNumber} &bull; {conversation.messageCount} messages
          </p>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-auto p-4 md:p-6 bg-[#efeae2] dark:bg-transparent dark:bg-dot-white/[0.05] bg-dot-black/[0.05]">
        <div className="max-w-3xl mx-auto space-y-4 pb-4">
          {conversation.messages?.length === 0 ? (
            <div className="text-center p-6 bg-background/80 backdrop-blur rounded-xl shadow-sm border mt-8 max-w-sm mx-auto">
              <Bot className="w-10 h-10 text-primary/40 mx-auto mb-3" />
              <p className="font-medium">No messages yet</p>
              <p className="text-sm text-muted-foreground mt-1">When the user sends a message, it will appear here.</p>
            </div>
          ) : (
            conversation.messages?.map((msg, i) => {
              const isAssistant = msg.role === "assistant";
              return (
                <div key={msg.id} className={cn("flex w-full", isAssistant ? "justify-end" : "justify-start")}>
                  <div className={cn(
                    "max-w-[85%] md:max-w-[75%] px-4 py-2.5 shadow-sm relative group flex flex-col",
                    isAssistant 
                      ? "bg-[#d9fdd3] dark:bg-primary text-black dark:text-primary-foreground rounded-2xl rounded-tr-sm" 
                      : "bg-white dark:bg-card border text-foreground rounded-2xl rounded-tl-sm"
                  )}>
                    <div className="text-[15px] whitespace-pre-wrap break-words leading-relaxed mb-1">
                      {msg.content}
                    </div>
                    <div className={cn(
                      "text-[10px] self-end mt-1 font-medium",
                      isAssistant ? "text-black/60 dark:text-primary-foreground/70" : "text-muted-foreground"
                    )}>
                      {format(new Date(msg.createdAt), "h:mm a")}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
