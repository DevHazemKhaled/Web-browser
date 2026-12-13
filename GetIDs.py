import asyncio
import os
import sys
from telethon import TelegramClient
from telethon.errors import (
    FloodWaitError,
    PhoneNumberInvalidError,
    ApiIdInvalidError,
    SessionPasswordNeededError,
    PhoneCodeInvalidError,
    PhoneCodeExpiredError,
)

# ============ الإعدادات (غير الأربعة دول بس) ============
api_id = 32153132                            # ← غير الرقم ده
api_hash = 'd33c8f505b9390e2bd97ddb94493642a'              # ← غير النص ده
phone_number = '+201002406273'               # ← غير الرقم ده
group_username = 'https://t.me/qureofix'  # ← حط لينك الجروب القديم

# ============ إعدادات اختيارية (سيبها زي ما هي) ============
output_file = 'members_ids.txt'
session_name = 'tg_session'
# ========================================================


async def login(client):
    """تسجيل الدخول مع دعم الكود و2FA"""
    if await client.is_user_authorized():
        print('✅ مسجل دخول بالفعل من الجلسة السابقة')
        return

    print('📱 جاري إرسال كود التحقق...')
    sent = await client.send_code_request(phone_number)
    print(f'   نوع الإرسال: {type(sent.type).__name__}')

    code = input('🔑 اكتب الكود اللي وصلك: ').strip()

    try:
        await client.sign_in(phone_number, code)
    except SessionPasswordNeededError:
        password = input('🔐 الحساب محمي بكلمة سر 2FA، اكتبها: ').strip()
        await client.sign_in(password=password)

    print('✅ تم تسجيل الدخول بنجاح')


async def main():
    client = TelegramClient(session_name, api_id, api_hash)
    await client.connect()

    try:
        # 1. تسجيل الدخول
        await login(client)

        # 2. جلب الجروب
        print(f'\n📋 جاري جلب بيانات الجروب...')
        entity = await client.get_entity(group_username)
        title = getattr(entity, 'title', 'المجموعة')
        print(f'   اسم المجموعة: {title}')

        # 3. سحب الأعضاء واحد واحد وحفظهم في الملف
        print(f'\n⏳ جاري سحب الأعضاء...')
        print(f'   الملف الناتج: {output_file}\n')

        count = 0
        skipped = 0

        with open(output_file, 'w', encoding='utf-8') as f:
            async for user in client.iter_participants(entity, aggressive=True):
                if user and user.id:
                    f.write(str(user.id) + '\n')
                    count += 1
                    if count % 100 == 0:
                        print(f'   ✅ تم سحب {count} عضو...')
                else:
                    skipped += 1

        # 4. التقرير النهائي
        print(f'\n🎉 تمت العملية بنجاح!')
        print(f'   ✅ عدد الأعضاء المسحوبين: {count}')
        print(f'   ⚠️ تم تخطي: {skipped}')
        print(f'   📁 الملف: {os.path.abspath(output_file)}')

    except PhoneNumberInvalidError:
        print('❌ صيغة رقم الهاتف غير صحيحة. لازم يبدأ بـ + وكود الدولة.')
    except ApiIdInvalidError:
        print('❌ api_id أو api_hash غير صحيحين. راجع my.telegram.org.')
    except PhoneCodeInvalidError:
        print('❌ الكود اللي كتبته غير صحيح. أعد تشغيل السكريبت.')
    except PhoneCodeExpiredError:
        print('❌ الكود انتهت صلاحيته. أعد تشغيل السكريبت.')
    except FloodWaitError as e:
        print(f'⚠️ تيليجرام طلب الانتظار {e.seconds} ثانية. أعد التشغيل بعدها.')
    except Exception as e:
        print(f'❌ خطأ غير متوقع: {type(e).__name__}: {e}')
    finally:
        await client.disconnect()
        print('\n👋 تم قطع الاتصال')


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print('\n⛔ تم إيقاف السكريبت يدويًا')
        sys.exit(0)