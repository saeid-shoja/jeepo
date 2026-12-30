'use client';

import {
  Bookmark,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  PackageSearch,
  Phone,
  ShoppingBag,
  User,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { ProfileEditDialog } from '@/components/profile/profile-edit-dialog';
import { ProfileFavoritesTab } from '@/components/profile/profile-favorites-tab';
import { ProfileMessagesTab } from '@/components/profile/profile-messages-tab';
import { ProfileProductsTab } from '@/components/profile/profile-products-tab';
import { PushNotificationsCard } from '@/components/profile/push-notifications-card';
import { ReferralInviteCard } from '@/components/profile/referral-invite-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useAuth } from '@/stores/auth-store';
import { useChatsUnreadStore } from '@/stores/chats-unread-store';
import { useMessagesUnreadStore } from '@/stores/messages-unread-store';

const PROFILE_TABS = ['products', 'favorites', 'messages'] as const;
type ProfileTab = (typeof PROFILE_TABS)[number];

function isProfileTab(value: string | null): value is ProfileTab {
  return PROFILE_TABS.includes(value as ProfileTab);
}

function DashboardContent() {
  const { user, loading: authLoading, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const unreadCount = useMessagesUnreadStore((s) => s.count);
  const chatsUnreadCount = useChatsUnreadStore((s) => s.count);
  const refreshUnreadCount = useMessagesUnreadStore((s) => s.refresh);
  const refreshChatsUnread = useChatsUnreadStore((s) => s.refresh);
  const [profile, setProfile] = useState<any>(null);

  const refreshProfile = useCallback(() => {
    return api.users
      .profile()
      .then(setProfile)
      .catch(() => {});
  }, []);

  const tabParam = searchParams.get('tab');
  const activeTab: ProfileTab = isProfileTab(tabParam) ? tabParam : 'products';

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?next=/dashboard');
      return;
    }
    if (user) {
      void refreshProfile();
      void refreshUnreadCount();
      void refreshChatsUnread();
    }
  }, [user, authLoading, router, refreshUnreadCount, refreshChatsUnread, refreshProfile]);

  const handleTabChange = (value: string) => {
    if (!isProfileTab(value)) return;
    const params = new URLSearchParams(searchParams.toString());
    if (value === 'products') {
      params.delete('tab');
    } else {
      params.set('tab', value);
    }
    const query = params.toString();
    router.replace(query ? `/dashboard?${query}` : '/dashboard');
  };

  if (authLoading) {
    return <div className="py-16 text-center text-gray-500">در حال بارگذاری...</div>;
  }

  if (!user) return null;

  return (
    <div className="container space-y-6">
      <div className="rounded-lg border bg-card p-4 md:p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 lg:h-16 lg:w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
            <User className="h-5 w-5 lg:h-8 lg:w-8" />
          </div>
          <div className="flex-1">
            <h1 className="text-base lg:text-xl font-bold">{profile?.name || user.name}</h1>
            <p className="flex items-center gap-1 text-xs lg:text-sm text-gray-500">
              <Phone className="h-3 w-3" />
              {user.phone}
            </p>
            {profile?.city && (
              <p className="flex items-center gap-1 text-xs lg:text-sm text-gray-500">
                <MapPin className="h-3 w-3" />
                {profile.city}
              </p>
            )}
            <div className="flex items-center gap-1">
              <p className="lg:text-2xl font-bold text-primary">
                {(profile?.activeListingsCount ?? 0).toLocaleString('fa-IR')}
              </p>
              <p className="text-xs text-gray-500">آگهی فعال</p>
              {profile != null &&
                (profile.totalListingsCount ?? 0) > (profile.activeListingsCount ?? 0) && (
                  <p className="text-[10px] text-gray-400">
                    از {(profile.totalListingsCount ?? 0).toLocaleString('fa-IR')} آگهی
                  </p>
                )}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <ProfileEditDialog
              profile={profile}
              onUpdated={(updated) => setProfile((prev: any) => ({ ...prev, ...updated }))}
            />
            <Button onClick={logout} variant="destructive" size="sm">
              <LogOut className="h-4 w-4" />
              <span className="hidden lg:inline">خروج</span>
            </Button>
          </div>
        </div>
        {profile && (
          <div className="mt-4 flex items-center gap-2 rounded-md border bg-muted/40 px-4 py-3">
            <Wallet className="size-4 text-primary" />
            <span className="text-sm font-medium">موجودی کیف پول</span>
            <span className="ms-auto font-bold text-primary">
              {(profile.walletBalance ?? 0).toLocaleString('fa-IR')} تومان
            </span>
          </div>
        )}
        {profile && (
          <div className="md:flex md:flex-wrap grid grid-cols-2 items-center gap-1 border-t mt-4 pt-3">
            <Link
              href="/chats"
              className="flex items-center justify-center gap-1 rounded-sm border px-2.5 py-2 formTextSize hover:bg-primary"
            >
              <MessageCircle className="h-3 w-3" />
              گفتگوها
              {chatsUnreadCount > 0 && (
                <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1 text-[10px]">
                  {chatsUnreadCount > 99 ? '99+' : chatsUnreadCount.toLocaleString('fa-IR')}
                </Badge>
              )}
            </Link>
            <Link
              href="/orders"
              className="flex items-center justify-center gap-1 rounded-sm border px-2.5 py-2 formTextSize hover:bg-primary"
            >
              <ShoppingBag className="h-3 w-3" />
              سفارش‌های من
            </Link>
          </div>
        )}
      </div>

      <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-3">
        {profile?.role !== 'ADMIN' && (
          <ReferralInviteCard
            referralCode={profile?.referralCode}
            referralCount={profile?.referralCount}
            boostCredits={profile?.boostCredits}
          />
        )}
        <PushNotificationsCard />
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
        <TabsList className="h-auto w-full flex-wrap sm:w-auto">
          <TabsTrigger value="products" className="gap-2">
            <PackageSearch className="size-4" />
            آگهی‌های من
          </TabsTrigger>
          <TabsTrigger value="favorites" className="gap-2">
            <Bookmark className="size-4" />
            ذخیره‌ها
          </TabsTrigger>
          <TabsTrigger value="messages" className="gap-2">
            <Mail className="size-4" />
            اعلان ها
            {unreadCount > 0 && (
              <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1 text-[10px]">
                {unreadCount > 99 ? '99+' : unreadCount.toLocaleString('fa-IR')}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="products">
          <ProfileProductsTab
            key={user.id}
            enabled={activeTab === 'products'}
            onListingsChanged={refreshProfile}
          />
        </TabsContent>
        <TabsContent value="favorites">
          <ProfileFavoritesTab enabled={activeTab === 'favorites'} />
        </TabsContent>
        <TabsContent value="messages">
          <ProfileMessagesTab enabled={activeTab === 'messages'} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-gray-500">در حال بارگذاری...</div>}>
      <DashboardContent />
    </Suspense>
  );
}
