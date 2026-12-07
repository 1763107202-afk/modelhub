grant execute on function public.lab_print_claim_qiniu(text) to service_role;
grant execute on function public.lab_print_qiniu_cleanup_claim(text) to service_role;
grant execute on function public.lab_print_qiniu_cleanup_done(text,uuid,boolean) to service_role;
